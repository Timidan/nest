// Nest gift boxes: a sign-up gift of a random amount of USDC, sent into a new user's Nest (their wallet, or one of
// their private pay links) once their rule is on, so the gift is invested by the rule they just set.
//
// The amounts are fixed before the first claim: `boxes` makes N amounts that add up to exactly the total, each between
// a floor and a ceiling, shuffles them and hands them out in that order. A fingerprint of the shuffled list (with a
// secret salt) is printed first; `reveal` prints the list and the salt afterwards, so anyone can check nothing was
// changed. The site never shows an amount except to the person opening that box.
//
// Who can claim: any Nest wallet with its rule on (the rule carries the signed not-a-US-person statement) and Telegram
// connected, never from the US. One gift per wallet, per Telegram account and per browser, and at most two a day per
// connection. A passkey wallet costs nothing to make; a Telegram account needs a phone number, so that is the real gate.
//
// The worker (no arguments) sends each claimed gift from the gift wallet (GIFT_KEY, its own small key) as a plain USDC
// transfer with Nest's builder code. Each transaction is signed and saved before it is broadcast, so a restart sends
// the same one again and can never pay a box twice. Without GIFT_KEY it is a dry run.
//
//   node src/lib/gift.ts boxes --total 15 --count 30 --min 0.30 --max 1.00   make the boxes
//   node src/lib/gift.ts reveal                                              print the list and the salt
//   node src/lib/gift.ts                                                     run the worker
import { createHash, randomBytes, randomInt } from "node:crypto";
import { concat, createWalletClient, encodeFunctionData, http, keccak256, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { builderSuffix, erc20Abi, publicClient, RPC, USDC } from "./chain.ts";
import { getDb } from "./db.ts";

export const GIFT_ADDRESS = (process.env.GIFT_ADDRESS?.toLowerCase() || undefined) as Hex | undefined;
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nest.timidan.xyz";
const MAX_TRIES = 3;
const transferAbi = parseAbi(["function transfer(address to, uint256 value) returns (bool)"]);
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const state = (k: string) => (getDb().prepare("SELECT value FROM state WHERE key = ?").get(k) as { value: string } | undefined)?.value;
const setState = (k: string, v: string) => getDb().prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(k, v);

/** N amounts in cents, each from `min` to `max`, adding up to exactly `total`, in random order. A few run large: the
 * spare cents above the floor are split by random weights with a long tail, then handed out a cent at a time. */
export function planBoxes(total: number, count: number, min: number, max: number): number[] {
  if (!(count > 0 && min > 0 && min <= max && count * min <= total && total <= count * max)) throw new Error(`${count} boxes of ${min} to ${max} cents cannot add up to ${total}`);
  const boxes = Array<number>(count).fill(min);
  let spare = total - count * min;
  const w = boxes.map(() => -Math.log(1 - randomInt(1, 1_000_000) / 1_000_000)); // exponential weights
  const sum = w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < count; i++) { const add = Math.min(max - min, Math.floor((spare * w[i]) / sum)); boxes[i] += add; }
  spare = total - boxes.reduce((a, b) => a + b, 0);
  while (spare > 0) { const i = randomInt(count); if (boxes[i] < max) { boxes[i]++; spare--; } }
  for (let i = count - 1; i > 0; i--) { const j = randomInt(i + 1); [boxes[i], boxes[j]] = [boxes[j], boxes[i]]; } // Fisher-Yates
  return boxes;
}

const fingerprint = (rows: { n: number; amount: number }[], salt: string) => createHash("sha256").update(JSON.stringify(rows.map((r) => [r.n, r.amount])) + salt).digest("hex");

const IP_PER_DAY = 2;
const left = () => (getDb().prepare("SELECT COUNT(*) AS n FROM gift_boxes WHERE status = 'sealed'").get() as { n: number }).n;

/** Whether gifts are open, how many boxes are left of how many, whether this wallet has opened one, and the latest
 * openings, without amounts: what was inside stays a surprise (a private gift is shown without its address). */
export function giftState(account?: string) {
  const db = getDb();
  const claimed = account ? !!db.prepare("SELECT 1 FROM gift_accounts WHERE account = ?").get(account.toLowerCase()) : false;
  const total = (db.prepare("SELECT COUNT(*) AS n FROM gift_boxes").get() as { n: number }).n;
  const recent = (db.prepare("SELECT n, to_address, private, claimed_at FROM gift_boxes WHERE status != 'sealed' ORDER BY claimed_at DESC LIMIT 6").all() as { n: number; to_address: string; private: number; claimed_at: number }[])
    .map((r) => ({ n: r.n, who: r.private ? null : `${r.to_address.slice(0, 6)}…${r.to_address.slice(-4)}`, at: r.claimed_at }));
  return { open: !!GIFT_ADDRESS && left() > 0, left: left(), total, claimed, recent };
}

/** One opened box's delivery, by its number (the claimer gets it back from the claim). */
export function giftBox(n: number) {
  const b = getDb().prepare("SELECT status, tx_hash FROM gift_boxes WHERE n = ? AND status != 'sealed'").get(n) as { status: string; tx_hash: string | null } | undefined;
  return { sent: b?.status === "sent", tx: b?.status === "sent" ? b.tx_hash : null };
}

type Claim = { account: string; to: string; privately: boolean; ip: string };
/**
 * Opens the next box for a wallet. Everything is checked and written in one database transaction, so two claims at
 * once can neither pass the same check twice nor take one box twice. The gift wallet must hold enough for every gift
 * not yet sent.
 */
export async function claimGift({ account, to, privately, ip }: Claim): Promise<{ amount: number; n: number } | { error: string; status: number }> {
  if (!GIFT_ADDRESS) return { error: "Gifts are not open yet.", status: 503 };
  const db = getDb();
  account = account.toLowerCase(); to = to.toLowerCase();
  if (!db.prepare("SELECT 1 FROM permissions WHERE account = ? AND revoked_at IS NULL").get(account)) return { error: "Set your rule first. The gift is invested by it.", status: 409 };
  const chat = (db.prepare("SELECT chat_id FROM telegram_chats WHERE account = ?").get(account) as { chat_id: string } | undefined)?.chat_id;
  if (!chat) return { error: "Connect Telegram first.", status: 409 };
  if (!privately && to !== account) return { error: "A gift goes to your own Nest wallet.", status: 400 };
  if (privately && !db.prepare("SELECT 1 FROM boxes WHERE box = ? AND bad = 0 AND ok > ?").get(to, Date.now() - 3_600_000)) return { error: "That private link is not ready. Make a link first, or send the gift to your wallet.", status: 409 };
  const balance = Number(await publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [GIFT_ADDRESS] }));
  const day = Math.floor(Date.now() / 86_400_000);
  const ipKey = createHash("sha256").update(`${ip}|${state("gift_salt") ?? ""}`).digest("hex").slice(0, 32);
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("SELECT 1 FROM gift_accounts WHERE account = ?").get(account)) throw new Said("This wallet has already opened a gift.", 409);
    if (db.prepare("SELECT 1 FROM gift_chats WHERE chat_id = ?").get(chat)) throw new Said("This Telegram account has already opened a gift.", 409);
    if (((db.prepare("SELECT n FROM gift_ips WHERE ip = ? AND day = ?").get(ipKey, day) as { n: number } | undefined)?.n ?? 0) >= IP_PER_DAY) throw new Said("Gifts from this connection are done for today.", 429);
    const box = db.prepare("SELECT n, amount FROM gift_boxes WHERE status = 'sealed' ORDER BY n LIMIT 1").get() as { n: number; amount: number } | undefined;
    if (!box) throw new Said("Every gift has been opened.", 410);
    const owed = (db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM gift_boxes WHERE status IN ('claimed', 'sending')").get() as { n: number }).n;
    if (owed + box.amount > balance) throw new Said("Gifts are paused for a moment while the gift wallet is topped up. Try again soon.", 503);
    const now = Date.now();
    db.prepare("INSERT INTO gift_accounts (account, claimed_at) VALUES (?, ?)").run(account, now);
    db.prepare("INSERT INTO gift_chats (chat_id, claimed_at) VALUES (?, ?)").run(chat, now);
    db.prepare("INSERT INTO gift_ips (ip, day, n) VALUES (?, ?, 1) ON CONFLICT (ip, day) DO UPDATE SET n = n + 1").run(ipKey, day);
    db.prepare("UPDATE gift_boxes SET status = 'claimed', to_address = ?, private = ?, claimed_at = ?, updated_at = ? WHERE n = ?").run(to, privately ? 1 : 0, now, now, box.n);
    db.exec("COMMIT");
    return { amount: box.amount / 1e6, n: box.n };
  } catch (e) {
    db.exec("ROLLBACK");
    if (e instanceof Said) return { error: e.message, status: e.status };
    throw e;
  }
}
class Said extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } }

/** Sends every claimed gift, one at a time. A transaction is saved before it goes out; one already saved is re-sent as is. */
export async function sendGifts(wallet: ReturnType<typeof createWalletClient> | undefined) {
  const db = getDb();
  const rows = db.prepare("SELECT n, amount, to_address, status, raw_tx, tx_hash, attempts FROM gift_boxes WHERE status IN ('claimed', 'sending') ORDER BY claimed_at").all() as
    { n: number; amount: number; to_address: Hex; status: string; raw_tx: Hex | null; tx_hash: Hex | null; attempts: number }[];
  for (const r of rows) {
    if (!wallet) { log(`[dry run] would send box ${r.n}`); continue; }
    let raw = r.raw_tx, hash = r.tx_hash;
    if (r.status === "claimed") {
      const req = await wallet.prepareTransactionRequest({
        account: wallet.account!, chain: base, to: USDC,
        data: concat([encodeFunctionData({ abi: transferAbi, functionName: "transfer", args: [r.to_address, BigInt(r.amount)] }), builderSuffix()]),
      });
      raw = await wallet.signTransaction(req as never);
      hash = keccak256(raw!);
      db.prepare("UPDATE gift_boxes SET status = 'sending', raw_tx = ?, tx_hash = ?, updated_at = ? WHERE n = ?").run(raw, hash, Date.now(), r.n);
    }
    await publicClient.sendRawTransaction({ serializedTransaction: raw! }).catch(() => {}); // already in or already mined: the receipt says which
    const receipt = await publicClient.waitForTransactionReceipt({ hash: hash!, timeout: 90_000 }).catch(() => null);
    if (!receipt) { log(`box ${r.n}: not mined yet, will look again`); continue; } // ponytail: a dropped transaction is re-sent each tick with its nonce; never replaced
    if (receipt.status === "success") { db.prepare("UPDATE gift_boxes SET status = 'sent', raw_tx = NULL, updated_at = ? WHERE n = ?").run(Date.now(), r.n); log(`box ${r.n} sent ${hash}`); }
    else db.prepare("UPDATE gift_boxes SET status = ?, raw_tx = NULL, tx_hash = NULL, attempts = attempts + 1, updated_at = ? WHERE n = ?").run(r.attempts + 1 >= MAX_TRIES ? "failed" : "claimed", Date.now(), r.n);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, ...args] = process.argv.slice(2);
  const arg = (name: string, d: number) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : d; };
  const db = getDb();
  if (cmd === "boxes") {
    if ((db.prepare("SELECT COUNT(*) AS n FROM gift_boxes").get() as { n: number }).n) { console.error("The boxes are already made. They are fixed once made."); process.exit(1); }
    const cents = (x: number) => Math.round(x * 100);
    const amounts = planBoxes(cents(arg("total", 15)), arg("count", 30), cents(arg("min", 0.3)), cents(arg("max", 1)));
    const salt = randomBytes(16).toString("hex");
    const rows = amounts.map((a, i) => ({ n: i + 1, amount: a * 10_000 })); // cents to USDC units
    db.exec("BEGIN");
    for (const r of rows) db.prepare("INSERT INTO gift_boxes (n, amount) VALUES (?, ?)").run(r.n, r.amount);
    db.exec("COMMIT");
    setState("gift_salt", salt); setState("gift_fingerprint", fingerprint(rows, salt));
    console.log(`${rows.length} boxes, $${(rows.reduce((s, r) => s + r.amount, 0) / 1e6).toFixed(2)} in all. Fingerprint (publish it before the first claim): ${state("gift_fingerprint")}`);
    console.log(`Claimed in the app at ${SITE}/app: make a wallet, set a rule, connect Telegram, crack the nest.`);
  } else if (cmd === "reveal") {
    const rows = db.prepare("SELECT n, amount FROM gift_boxes ORDER BY n").all() as { n: number; amount: number }[];
    console.log(JSON.stringify(rows.map((r) => [r.n, r.amount])), `salt ${state("gift_salt")}`, `fingerprint ${fingerprint(rows, state("gift_salt") ?? "")}`);
  } else {
    const key = process.env.GIFT_KEY as Hex | undefined;
    const account = key ? privateKeyToAccount(key) : undefined;
    const wallet = account ? createWalletClient({ account, chain: base, transport: http(RPC) }) : undefined;
    if (account && GIFT_ADDRESS && account.address.toLowerCase() !== GIFT_ADDRESS) { console.error("GIFT_KEY is not GIFT_ADDRESS's key."); process.exit(1); }
    log(`gift worker${wallet ? ` as ${account!.address}` : " (dry run: no GIFT_KEY)"}`);
    const once = process.argv.includes("--once");
    for (;;) {
      try { await sendGifts(wallet); } catch (e) { log("tick failed:", (e as Error).message); }
      if (once) break;
      await new Promise((r) => setTimeout(r, 4_000));
    }
    process.exit(0);
  }
}
