import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

// ponytail: one SQLite file on one server. Move to Postgres if this ever needs two app instances.
const target = process.env.DATABASE_FILE ?? "data/stocks.db";
const file = target === ":memory:" ? target : resolve(/*turbopackIgnore: true*/ target);

// Schema changes go in a new entry at the end. Each runs once, in order, tracked by PRAGMA user_version.
const MIGRATIONS = [
  `
-- One row per thing that happened to a stock or its token: a filing, a news story, a corporate action, a price read.
-- id is stable per source item, so re-ingesting the same story is a no-op.
CREATE TABLE items (
  id TEXT PRIMARY KEY, ticker TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('filing', 'news', 'action', 'token')),
  title TEXT NOT NULL, url TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL, data TEXT, fetched_at INTEGER NOT NULL);
CREATE INDEX items_ticker_at ON items (ticker, at DESC);
`,
  `
-- The model's current read of each stock. basis fingerprints the items it was written from, so it is rewritten only when they change.
CREATE TABLE summaries (ticker TEXT PRIMARY KEY, text TEXT NOT NULL, sources TEXT NOT NULL, basis TEXT NOT NULL, at INTEGER NOT NULL);
`,
  `
-- The source text the model may quote (filings, press releases, newsroom posts, rules). Quotes are checked against it word for word.
ALTER TABLE items ADD COLUMN text TEXT;
`,
  `
-- Nest. Money lives on Base; these rows are rules and records derived from chain, all re-readable from it.
-- Amounts are USDC base units (6 decimals). Addresses are lowercase.
CREATE TABLE accounts (
  address TEXT PRIMARY KEY, country TEXT, not_us_attested_at INTEGER, team INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE rules (
  account TEXT PRIMARY KEY REFERENCES accounts (address), keep_bps INTEGER NOT NULL CHECK (keep_bps BETWEEN 0 AND 10000),
  stocks TEXT NOT NULL, weekly_cap INTEGER NOT NULL, updated_at INTEGER NOT NULL);
-- The spend permission the user signed in their wallet, exactly as signed. approved_tx is set once it is on chain.
CREATE TABLE permissions (
  hash TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts (address), permission TEXT NOT NULL, signature TEXT NOT NULL,
  approved_tx TEXT, revoked_at INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX permissions_account ON permissions (account, created_at DESC);
-- Every USDC transfer into a registered account, once, keyed by where it sits on chain.
CREATE TABLE deposits (
  tx_hash TEXT NOT NULL, log_index INTEGER NOT NULL, account TEXT NOT NULL, from_address TEXT NOT NULL, amount INTEGER NOT NULL,
  block_number INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (tx_hash, log_index));
CREATE INDEX deposits_account ON deposits (account, at DESC);
-- One investment per deposit. The row is written before anything is broadcast; memo ties it to the Invested event.
CREATE TABLE investments (
  memo TEXT PRIMARY KEY, deposit_tx TEXT NOT NULL, deposit_log INTEGER NOT NULL, account TEXT NOT NULL,
  usdc_in INTEGER NOT NULL, legs TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'confirmed', 'failed', 'skipped')), reason TEXT,
  tx_hash TEXT, delivered TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE (deposit_tx, deposit_log));
CREATE INDEX investments_account ON investments (account, created_at DESC);
CREATE INDEX investments_status ON investments (status);
CREATE TABLE links (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts (address), note TEXT, amount INTEGER, created_at INTEGER NOT NULL);
-- Small facts the loops keep between runs, such as the last block the watcher scanned.
CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`,
  `
-- Relative weights between the picked stocks, {"NVDA": 3, "ANT": 1}. NULL means equal. Saved only with a signed permission.
ALTER TABLE rules ADD COLUMN weights TEXT;
`,
  `
-- revoke_tx: the on-chain revoke the operator relayed once the permission was turned off or replaced.
-- created_block: Base's block when the permission was saved. A transfer at or before it is not one of this rule's payments.
ALTER TABLE permissions ADD COLUMN revoke_tx TEXT;
ALTER TABLE permissions ADD COLUMN created_block INTEGER;
`,
  `
-- watched: 1 once the operator's scan has covered this permission from the block it was saved at.
-- investments.permission: the permission a buy was planned under. It is never sent under another.
ALTER TABLE permissions ADD COLUMN watched INTEGER NOT NULL DEFAULT 0;
ALTER TABLE investments ADD COLUMN permission TEXT;
`,
  `
-- raw_tx: the signed buy, kept until Base has mined it, so a broadcast that did not go through is sent again as the same transaction.
ALTER TABLE investments ADD COLUMN raw_tx TEXT;
`,
  `
-- nonce: the operator nonce a sent buy was signed with. Once Base has used that nonce for anything else, the buy can never be mined.
ALTER TABLE investments ADD COLUMN nonce INTEGER;
`,
  `
-- mined_at: when Base mined a buy (its block's time, in ms). The 7-day limit is counted from this.
ALTER TABLE investments ADD COLUMN mined_at INTEGER;
`,
  `
-- attempts: how many times a buy was sent again after its transaction could no longer invest it. The router invests a payment at most once.
ALTER TABLE investments ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
`,
  `
-- settled: 1 when the user chose to wait until Base's safe block contains a payment before it is bought. Slower, and safe
-- against Base reordering recent blocks. Part of the signed rule.
ALTER TABLE rules ADD COLUMN settled INTEGER NOT NULL DEFAULT 0;
`,
  `
-- The private pay-in pool. boxes: a client's payment address. payload holds the wallet, salt and payout choice, sealed in
-- the browser to the payout worker's key, so the site never has them in the clear. bad: the worker opened it and it did
-- not match its box.
CREATE TABLE boxes (box TEXT PRIMARY KEY, box_hash TEXT NOT NULL UNIQUE, payload TEXT NOT NULL, created_at INTEGER NOT NULL, bad INTEGER NOT NULL DEFAULT 0);
-- leaves: every note in the pool, anyone's, in order, so the tree can be rebuilt. Ours get due_at (when to pay it out)
-- and paid_tx.
CREATE TABLE leaves (idx INTEGER PRIMARY KEY, box_hash TEXT NOT NULL, amount INTEGER NOT NULL, leaf TEXT NOT NULL, block INTEGER NOT NULL, due_at INTEGER, paid_tx TEXT);
`,
  `
-- final: 1 once Base's safe block shows the note spent. A paid_tx that a reorder removed is cleared and paid again.
ALTER TABLE leaves ADD COLUMN final INTEGER NOT NULL DEFAULT 0;
`,
  `
-- ok: when the worker last confirmed the box opens, matches and its wallet has a live, unexpired rule (ms; 0 = not now).
-- The pay page serves a box only if that was within the last hour, so it lapses on its own if the worker stops.
ALTER TABLE boxes ADD COLUMN ok INTEGER NOT NULL DEFAULT 0;
`,
  `
-- Payout transactions name the wallet; beside a note they would link it to its box. Keep only markers.
UPDATE leaves SET paid_tx = 'sent' WHERE paid_tx IS NOT NULL AND paid_tx NOT IN ('sent', 'spent');
`,
  `
-- Sell limits: a stock spend permission for NestRebalancer, so Nest can sell over-target stock and buy the user's own
-- mix with it. Kept apart from permissions, whose latest live row is the rule. Nest reserves the exact permission
-- before the wallet signs it (signature NULL until then), so any signature it may ever meet is one it can cancel.
-- All of an account's live rows carry the same mix (extra_data); new ones are reserved only once every older one is
-- revoked on chain.
CREATE TABLE sell_limits (hash TEXT PRIMARY KEY, account TEXT NOT NULL, ticker TEXT NOT NULL, extra_data TEXT NOT NULL, permission TEXT NOT NULL, signature TEXT,
  created_at INTEGER NOT NULL, approved_tx TEXT, revoked_at INTEGER, revoke_tx TEXT);
-- One row per rebalance, made before anything is sent; settled like buys, from done(memo) and the operator's nonce.
-- status: pending, sent, done, failed, skipped (closed before it was sent). buys: [{ticker, usdcIn}]. delivered: what each buy brought, from Bought events.
CREATE TABLE rebalances (memo TEXT PRIMARY KEY, account TEXT NOT NULL, ticker TEXT NOT NULL, units INTEGER NOT NULL, buys TEXT NOT NULL, limit_hash TEXT NOT NULL,
  status TEXT NOT NULL, tx_hash TEXT, raw_tx TEXT, nonce INTEGER, attempts INTEGER NOT NULL DEFAULT 0, reason TEXT, proceeds INTEGER, delivered TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, mined_at INTEGER);
`,
  `
-- The previous entry first ran with sell_limits.signature NOT NULL; a reservation has no signature until the wallet
-- signs it. Rebuilt with the column nullable (a no-op change where it already is).
CREATE TABLE sell_limits_v2 (hash TEXT PRIMARY KEY, account TEXT NOT NULL, ticker TEXT NOT NULL, extra_data TEXT NOT NULL, permission TEXT NOT NULL, signature TEXT,
  created_at INTEGER NOT NULL, approved_tx TEXT, revoked_at INTEGER, revoke_tx TEXT);
INSERT INTO sell_limits_v2 SELECT hash, account, ticker, extra_data, permission, signature, created_at, approved_tx, revoked_at, revoke_tx FROM sell_limits;
DROP TABLE sell_limits;
ALTER TABLE sell_limits_v2 RENAME TO sell_limits;
`,
  `
-- Telegram. links: a one-time code the app hands out (after a wallet signature) for /start in the bot, 10 minutes.
-- chats: the chat an account's notifications go to (one per account). sent: what was sent to which chat, keyed by
-- event and state, so a restart never repeats a message.
CREATE TABLE telegram_links (code TEXT PRIMARY KEY, account TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE telegram_chats (account TEXT PRIMARY KEY, chat_id TEXT NOT NULL, linked_at INTEGER NOT NULL);
CREATE TABLE telegram_sent (key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
`,
  `
-- Gift boxes from the December 2026 sign-up gift giveaway, which has ended; kept as a record. A fixed, shuffled set of
-- USDC amounts made before the first claim, handed out in
-- order, one per claim. codes: one-time claim codes the team hands out. accounts: who has claimed, kept apart from the
-- boxes so a private gift's link (to_address is then a pay box) is not stored next to its wallet.
CREATE TABLE gift_boxes (n INTEGER PRIMARY KEY, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'sealed', to_address TEXT, private INTEGER NOT NULL DEFAULT 0,
  code TEXT, raw_tx TEXT, tx_hash TEXT, attempts INTEGER NOT NULL DEFAULT 0, claimed_at INTEGER, updated_at INTEGER);
CREATE TABLE gift_codes (code TEXT PRIMARY KEY, created_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE gift_accounts (account TEXT PRIMARY KEY, claimed_at INTEGER NOT NULL);
`,
  `
-- From the December 2026 sign-up gift giveaway, which has ended; kept as a record.
-- Gifts without codes: one per Telegram chat (a phone number stands behind each), and a few a day per connection,
-- kept as a salted hash of the address, never the address itself.
CREATE TABLE gift_chats (chat_id TEXT PRIMARY KEY, claimed_at INTEGER NOT NULL);
CREATE TABLE gift_ips (ip TEXT NOT NULL, day INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (ip, day));
`,
  `
-- What the Telegram bot read from Base itself: USDC or stock leaving a linked wallet, and stock arriving from outside
-- Nest. One row per transfer, so each is told once.
CREATE TABLE telegram_events (key TEXT PRIMARY KEY, account TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);
`,
];

let db: DatabaseSync | undefined;

export function getDb() {
  if (db) return db;
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = user_version; v < MIGRATIONS.length; v++) {
    db.exec(MIGRATIONS[v]);
    db.exec(`PRAGMA user_version = ${v + 1}`);
  }
  // Sell orders a wallet signed (NestSeller). ponytail: created here rather than as a numbered migration, because the
  // live branch and the BLS branch number their migrations differently; fold it into the list once they merge.
  db.exec(`CREATE TABLE IF NOT EXISTS sales (hash TEXT PRIMARY KEY, account TEXT NOT NULL, ticker TEXT NOT NULL, units INTEGER NOT NULL,
    min_usdc INTEGER NOT NULL, permission TEXT NOT NULL, signature TEXT NOT NULL, status TEXT NOT NULL, tx_hash TEXT,
    nonce INTEGER, proceeds INTEGER, reason TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
  // Buys an approved agent (Bankr, from its seat) made for a Nest wallet, read from the router's events by the operator.
  db.exec(`CREATE TABLE IF NOT EXISTS agent_buys (tx_hash TEXT NOT NULL, log_index INTEGER NOT NULL, account TEXT NOT NULL, agent TEXT NOT NULL,
    stock TEXT NOT NULL, usdc_in INTEGER NOT NULL, stock_out INTEGER NOT NULL, block_number INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (tx_hash, log_index))`);
  // The name an account shows on its public pay link, set only by its own wallet's signature (/api/name). No row: no name.
  db.exec("CREATE TABLE IF NOT EXISTS names (account TEXT PRIMARY KEY, name TEXT NOT NULL, at INTEGER NOT NULL)");
  // Our own wallets are flagged every time the database opens, so one added to TEAM_ACCOUNTS after it first signed
  // in is still kept out of the outside-user numbers on /proof.
  for (const a of (process.env.TEAM_ACCOUNTS ?? "").toLowerCase().split(",").filter(Boolean)) db.prepare("UPDATE accounts SET team = 1 WHERE address = ?").run(a.trim());
  return db;
}

/**
 * USDC (base units) invested for an account in the last seven days, across every permission it has had, dated by
 * when Base mined each buy: Nest's buys and those an agent made from its seat, which spend the same weekly limit. This is
 * what the weekly limit means: at most this much in any seven days. A new permission starts with a fresh allowance on
 * chain; counting this way keeps a rule change from resetting the week.
 */
export const weekSpend = (account: string, now: number) =>
  (getDb().prepare(`SELECT (SELECT COALESCE(SUM(usdc_in), 0) FROM investments WHERE account = ?1 AND status = 'confirmed' AND COALESCE(mined_at, updated_at) > ?2)
    + (SELECT COALESCE(SUM(usdc_in), 0) FROM agent_buys WHERE account = ?1 AND at > ?2) AS n`)
    .get(account, now - 7 * 86_400_000) as { n: number }).n; // `now` is Base's time

// A buy that did not go through is sent at most this many times: three automatic tries, then up to three by hand (/api/retry).
export const MAX_TRIES = 5;

/**
 * What /api/account last answered for an address, kept for a few seconds. Building that answer costs several reads of
 * Base on the connection the operator also depends on, so a stranger reloading a page must not be able to spend it.
 * A route that changes an account drops its entry.
 */
export const accountCache = new Map<string, { at: number; body: unknown }>();

const stateOf = (k: string) => (getDb().prepare("SELECT value FROM state WHERE key = ?").get(k) as { value: string } | undefined)?.value;

/** An account's selling generation: every stop raises it, so a request that began before a stop can't land after it. */
export const sellingGen = (account: string) => Number(stateOf(`selling_gen:${account}`) ?? 0);

/**
 * Stops an account's live sell limits (all of them, or those whose mix is not `keepMix`), reserved or signed, and
 * closes its unsent rebalances. Run when the user stops selling, turns the rule off, or saves a rule. The operator
 * then cancels each limit on chain: a reserved one too, since its signature may exist outside Nest.
 */
export function stopSelling(account: string, reason: string, keepMix?: string) {
  const db = getDb(), now = Date.now();
  db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`selling_gen:${account}`, String(sellingGen(account) + 1));
  const changed = keepMix === undefined
    ? db.prepare("UPDATE sell_limits SET revoked_at = ? WHERE account = ? AND revoked_at IS NULL").run(now, account).changes
    : db.prepare("UPDATE sell_limits SET revoked_at = ? WHERE account = ? AND revoked_at IS NULL AND extra_data != ?").run(now, account, keepMix.toLowerCase()).changes;
  if (changed) db.prepare("UPDATE rebalances SET status = 'skipped', reason = ?, updated_at = ? WHERE account = ? AND status = 'pending'").run(reason, now, account);
}

type Grant = { ticker: string; hash: string; permission: Record<string, unknown> };

/**
 * Reserves the exact sell limits a wallet is about to sign, before it signs them: so every signature Nest may later
 * meet is one it knows and can cancel on chain. One mix at a time: nothing is reserved while an older limit waits for
 * its revoke at Base's safe block or carries another mix, or if selling was stopped since `gen` was read. An unsigned
 * reservation for the same stock is handed out again rather than replaced. Returns what is left to sign, or why not.
 */
export function reserveSellLimits(account: string, gen: number, mix: string, candidates: Grant[], newPerDay: number): { grants: Grant[] } | { error: string } {
  const db = getDb(), now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const no = (error: string) => { db.exec("ROLLBACK"); return { error }; };
    if (sellingGen(account) !== gen) return no("Selling was just stopped or your rule changed. Try again.");
    const rows = db.prepare("SELECT ticker, hash, permission, signature, extra_data, revoked_at FROM sell_limits WHERE account = ? AND revoke_tx IS NULL").all(account) as
      { ticker: string; hash: string; permission: string; signature: string | null; extra_data: string; revoked_at: number | null }[];
    if (rows.some((r) => r.revoked_at)) return no("Your earlier sell limits are still being cancelled on Base. Try again in a few minutes.");
    if (rows.some((r) => r.extra_data !== mix)) return no("Your mix changed. Stop selling first, then allow it again.");
    let made = (db.prepare("SELECT COUNT(*) AS n FROM sell_limits WHERE account = ? AND created_at > ?").get(account, now - 86_400_000) as { n: number }).n;
    const grants: Grant[] = [];
    for (const c of candidates) {
      const have = rows.find((r) => r.ticker === c.ticker);
      if (have) { if (!have.signature) grants.push({ ticker: have.ticker, hash: have.hash, permission: JSON.parse(have.permission) }); continue; }
      if (++made > newPerDay) return no("You have changed your sell limits several times today. Try again tomorrow.");
      db.prepare("INSERT INTO sell_limits (hash, account, ticker, extra_data, permission, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(c.hash, account, c.ticker, mix, JSON.stringify(c.permission), now);
      grants.push(c);
    }
    db.exec("COMMIT");
    return { grants };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Activates a sell limit the wallet signed (its signature already checked on chain): only a reservation still live
 * under the account's current mix. A valid signed limit Nest never reserved, from an account with a live rule and
 * within the day's count, is recorded as stopped so the operator cancels it on chain; any other is refused without
 * creating work Nest pays for. Returns null when active, or why not.
 */
export function activateSellLimit(account: string, hash: string, ticker: string, permission: { extraData: string }, signature: string, mix: string | null, perDay: number): string | null {
  const db = getDb(), now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT extra_data, signature, revoked_at FROM sell_limits WHERE hash = ? AND account = ?").get(hash, account) as { extra_data: string; signature: string | null; revoked_at: number | null } | undefined;
    let why: string | null = null;
    const today = () => (db.prepare("SELECT COUNT(*) AS n FROM sell_limits WHERE account = ? AND created_at > ?").get(account, now - 86_400_000) as { n: number }).n;
    if (!row && (!mix || today() >= perDay)) why = "This limit is not one Nest asked for. Reload the page and allow selling again.";
    else if (!row) {
      db.prepare("INSERT OR IGNORE INTO sell_limits (hash, account, ticker, extra_data, permission, signature, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(hash, account, ticker, permission.extraData.toLowerCase(), JSON.stringify(permission), signature, now, now);
      why = "This limit is not one Nest asked for, so Nest cancels it on Base. Reload the page and allow selling again.";
    } else if (row.revoked_at) why = "Selling was stopped or your mix changed meanwhile. Nest cancels this limit on Base.";
    else if (!mix || row.extra_data !== mix) {
      db.prepare("UPDATE sell_limits SET revoked_at = ? WHERE hash = ?").run(now, hash);
      why = "Your rule changed meanwhile. Nest cancels this limit on Base; allow selling again.";
    } else db.prepare("UPDATE sell_limits SET signature = ? WHERE hash = ?").run(signature, hash);
    db.exec("COMMIT");
    return why;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"; // Telegram start codes: letters and digits only

/** A one-time code that links `account` to the Telegram chat that sends /start <code> within 10 minutes. */
export function telegramCode(account: string) {
  const db = getDb(), now = Date.now();
  const code = Array.from({ length: 12 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
  db.prepare("DELETE FROM telegram_links WHERE expires_at < ?").run(now);
  db.prepare("INSERT INTO telegram_links (code, account, expires_at) VALUES (?, ?, ?)").run(code, account, now + 10 * 60_000);
  return code;
}

/** Uses a code (once): links its account to `chatId` and returns the account, or null if the code is unknown, used or expired. */
export function telegramLink(code: string, chatId: string): string | null {
  const db = getDb(), now = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT account FROM telegram_links WHERE code = ? AND expires_at > ?").get(code, now) as { account: string } | undefined;
    db.prepare("DELETE FROM telegram_links WHERE code = ?").run(code);
    if (row) db.prepare("INSERT INTO telegram_chats (account, chat_id, linked_at) VALUES (?, ?, ?) ON CONFLICT (account) DO UPDATE SET chat_id = excluded.chat_id, linked_at = excluded.linked_at").run(row.account, chatId, now);
    db.exec("COMMIT");
    return row?.account ?? null;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Disconnects an account (from the app), or every account a chat follows (/stop, or the user blocked the bot). */
export const telegramUnlink = (by: { account?: string; chatId?: string }) =>
  by.account ? getDb().prepare("DELETE FROM telegram_chats WHERE account = ?").run(by.account).changes : getDb().prepare("DELETE FROM telegram_chats WHERE chat_id = ?").run(by.chatId!).changes;
