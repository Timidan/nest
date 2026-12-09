// The Telegram bot. It links a Nest account to a chat (/start <code> from the app's Connect Telegram) and tells that
// chat what happens to the account from then on: money landed, invested or not, rebalanced or not. /balance and
// /status answer from Base and Nest's records at that moment. Its own process,
// on the same database as the operator; it holds no wallet key, only the bot's token. Long polling, so it runs on any
// machine, no webhook. Only one may poll a bot at a time.
// Run: node --env-file=.env.local --env-file=telegram.env src/lib/telegram.ts [--once]
import { pad, parseAbiItem, type Hex } from "viem";
import { BASESCAN, erc20Abi, POOL, publicClient, REBALANCER, ROUTER, SPM, USDC } from "./chain.ts";
import { POOLS } from "./pools.ts";
import { getDb, telegramLink, telegramUnlink, weekSpend } from "./db.ts";
import { holdingsOf } from "./holdings.ts";
import { PICKABLE, WEIGHT_DEFAULT } from "./rules.ts";
import { STOCKS } from "./stocks.ts";
import { driftBps } from "../../skills/nest/scripts/lib/engine.mjs";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API = process.env.TELEGRAM_API ?? "https://api.telegram.org";
const ONCE = process.argv.includes("--once");
const db = getDb();
const state = (k: string) => (db.prepare("SELECT value FROM state WHERE key = ?").get(k) as { value: string } | undefined)?.value;
const setState = (k: string, v: string) => db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(k, v);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (units: number) => `$${(units / 1e6).toFixed(2)}`;
const tickerOf = (token: string) => STOCKS.find((s) => s.token.toLowerCase() === token.toLowerCase())?.ticker ?? short(token);
type Delivered = { stock: string; stockOut: string }[];
const bought = (d: string | null) => (d ? (JSON.parse(d) as Delivered) : []).map((x) => `${(Number(x.stockOut) / 1e8).toFixed(5)} ${tickerOf(x.stock)}c`).join(", ");

class BotError extends Error {
  code: number;
  constructor(message: string, code: number) { super(message); this.code = code; }
}
async function call<T>(method: string, body: object): Promise<T> {
  const res = await fetch(`${API}/bot${TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json()) as { ok: boolean; result: T; description?: string; error_code?: number };
  if (!j.ok) throw new BotError(j.description ?? method, j.error_code ?? res.status);
  return j.result;
}
const say = (chat: string | number, text: string) => call("sendMessage", { chat_id: chat, text, link_preview_options: { is_disabled: true } });

/** What the chat said: /start <code> links it, /stop unlinks it. The offset is kept, so no message is handled twice. */
async function updates() {
  type Update = { update_id: number; message?: { text?: string; chat: { id: number; type: string } } };
  let list: Update[];
  try {
    list = await call<Update[]>("getUpdates", { offset: Number(state("telegram_offset") ?? 0), timeout: ONCE ? 0 : 25, allowed_updates: ["message"] });
  } catch (e) {
    if (e instanceof BotError && e.code === 409) { console.error("Another process is already reading this bot's messages. Stop it: only one may run."); process.exit(1); }
    throw e;
  }
  for (const u of list) {
    const m = u.message, text = m?.text?.trim() ?? "";
    if (m && m.chat.type === "private") try {
      const chat = String(m.chat.id), cmd = text.split(/\s+/)[0].replace(/@\w+$/, ""); // "/status@nest_bot" too
      if (text.startsWith("/start")) {
        const code = text.split(/\s+/)[1] ?? "";
        const account = /^[A-Za-z0-9]{12}$/.test(code) ? telegramLink(code, chat) : null;
        await say(chat, account
          ? `Connected to Nest ${short(account)}. Payments, buys and rebalances show up here. /stop to disconnect.`
          : "That link has expired or was used. In the Nest app, press Connect Telegram again.");
      } else if (cmd === "/stop") {
        await say(chat, telegramUnlink({ chatId: chat }) ? "Disconnected from Nest." : "This chat is not connected to a Nest.");
      } else if (cmd === "/balance" || cmd === "/status") {
        const accounts = (db.prepare("SELECT account FROM telegram_chats WHERE chat_id = ?").all(chat) as { account: string }[]).map((r) => r.account);
        if (!accounts.length) await say(chat, "This chat is not connected to a Nest. In the Nest app, press Connect Telegram.");
        for (const a of accounts) await say(chat, cmd === "/balance" ? await balance(a) : await status(a));
      }
    } catch (e) {
      console.error(new Date().toISOString(), "telegram reply:", e instanceof Error ? e.message : e);
    }
    setState("telegram_offset", String(u.update_id + 1));
  }
}

const ago = (ms: number) => { const m = Math.round((Date.now() - ms) / 60_000); return m < 60 ? `${Math.max(m, 1)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** /balance: USDC and each stock with its value now, from Base. */
async function balance(account: string) {
  try {
    const [usdc, held] = await Promise.all([
      publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [account as Hex] }),
      holdingsOf(account as Hex, PICKABLE),
    ]);
    const inStocks = held.reduce((t, h) => t + (h.now ?? 0), 0), cash = Number(usdc) / 1e6;
    return [`Nest ${short(account)}`, `USDC ${cash.toFixed(2)}`,
      ...(held.length ? held.map((h) => `${h.ticker} ${h.units.toFixed(5)} · ${dollars(h.now ?? 0)}`) : ["No stocks yet."]),
      `Total ${dollars(cash + inStocks)}`].join("\n");
  } catch {
    return "Unable to read your balance from Base right now. Try again in a minute.";
  }
}

/** /status: the rule, this week against its limit, how far the mix is off, selling, the last payment and buy. */
async function status(account: string) {
  const rule = db.prepare("SELECT keep_bps, stocks, weights, weekly_cap FROM rules WHERE account = ?").get(account) as { keep_bps: number; stocks: string; weights: string | null; weekly_cap: number } | undefined;
  const on = !!db.prepare("SELECT 1 FROM permissions WHERE account = ? AND revoked_at IS NULL").get(account);
  if (!rule || !on) return `Nest ${short(account)}\nRule: off.`;
  const picked = JSON.parse(rule.stocks) as string[], w = JSON.parse(rule.weights ?? "{}") as Record<string, number>;
  const total = picked.reduce((t, x) => t + (w[x] ?? WEIGHT_DEFAULT), 0), targets = Object.fromEntries(picked.map((x) => [x, (w[x] ?? WEIGHT_DEFAULT) / total]));
  const lines = [`Nest ${short(account)}`, `Rule: keep ${rule.keep_bps / 100}%, invest ${100 - rule.keep_bps / 100}% into ${picked.map((x) => `${x} ${Math.round(targets[x] * 100)}%`).join(", ")}`,
    `This week: ${dollars(weekSpend(account, Date.now()) / 1e6)} of ${dollars(rule.weekly_cap / 1e6)} invested`];
  try {
    const held = await holdingsOf(account as Hex, picked);
    if (held.length) lines.push(`Mix: ${(driftBps(Object.fromEntries(held.map((h) => [h.ticker, h.now ?? 0])), targets) / 100).toFixed(0)} points off target`);
  } catch { /* the rest still answers */ }
  lines.push(`Selling to rebalance: ${db.prepare("SELECT 1 FROM sell_limits WHERE account = ? AND revoked_at IS NULL AND signature IS NOT NULL").get(account) ? "on" : "off"}`);
  const pay = db.prepare("SELECT amount, at FROM deposits WHERE account = ? ORDER BY at DESC LIMIT 1").get(account) as { amount: number; at: number } | undefined;
  const buy = db.prepare("SELECT usdc_in, updated_at FROM investments WHERE account = ? AND status = 'confirmed' ORDER BY updated_at DESC LIMIT 1").get(account) as { usdc_in: number; updated_at: number } | undefined;
  if (pay) lines.push(`Last payment: ${usd(pay.amount)}, ${ago(pay.at)}`);
  if (buy) lines.push(`Last buy: ${usd(buy.usdc_in)}, ${ago(buy.updated_at)}`);
  return lines.join("\n");
}

const GIFT = process.env.GIFT_ADDRESS?.toLowerCase();
const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const NEST = new Set([ROUTER, SPM, REBALANCER, POOL, ...Object.values(POOLS).map((p) => p.pool)].filter(Boolean).map((a) => a!.toLowerCase()));
const TOKENS = [USDC as Hex, ...STOCKS.filter((s) => PICKABLE.includes(s.ticker)).map((s) => s.token)];
const amountOf = (token: string, v: bigint) => (token.toLowerCase() === USDC.toLowerCase() ? `${(Number(v) / 1e6).toFixed(2)} USDC` : `${(Number(v) / 1e8).toFixed(5)} ${tickerOf(token)}c`);

/**
 * Money moving outside Nest, read from Base: USDC or stock leaving a linked wallet, and stock arriving from anyone but
 * Nest (USDC arriving is already "Landed"). Transfers to or from Nest's own contracts and pools are buys, sales and
 * payouts, told elsewhere. Starts from the newest block the first time; a few blocks behind the tip after that.
 */
async function moves() {
  const accounts = (db.prepare("SELECT DISTINCT account FROM telegram_chats").all() as { account: string }[]).map((r) => pad(r.account as Hex));
  const head = (await publicClient.getBlockNumber()) - 3n;
  const from = BigInt(state("telegram_moves_block") ?? String(head)) + 1n;
  if (!accounts.length || from > head) return setState("telegram_moves_block", String(head));
  const to = from + 1999n < head ? from + 1999n : head;
  const logs = (await Promise.all([
    publicClient.getLogs({ address: TOKENS, event: transfer, args: { from: accounts as never }, fromBlock: from, toBlock: to }),
    publicClient.getLogs({ address: TOKENS.slice(1), event: transfer, args: { to: accounts as never }, fromBlock: from, toBlock: to }),
  ])).flat();
  const add = db.prepare("INSERT OR IGNORE INTO telegram_events (key, account, text, at) VALUES (?, ?, ?, ?)");
  for (const l of logs) {
    const a = l.args.from!.toLowerCase(), b = l.args.to!.toLowerCase(), out = accounts.includes(pad(a as Hex));
    const other = out ? b : a;
    if (NEST.has(other) || a === b) continue;
    const what = amountOf(l.address, l.args.value ?? 0n), link = `${BASESCAN}/tx/${l.transactionHash}`;
    add.run(`mv:${l.transactionHash}:${l.logIndex}`, out ? a : b, out ? `Sent: ${what} to ${short(other)}. ${link}` : `Received: ${what} from ${short(other)}. ${link}`, Date.now());
  }
  setState("telegram_moves_block", String(to));
}

/** Everything that happened to an account since it was linked, one line each, keyed by event and state. */
function eventsFor(account: string, since: number): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  // The rule: switched on, changed (a new permission over an older one), or turned off (no live permission left).
  const perms = db.prepare("SELECT hash, created_at, revoked_at FROM permissions WHERE account = ? ORDER BY created_at").all(account) as { hash: string; created_at: number; revoked_at: number | null }[];
  const rule = db.prepare("SELECT keep_bps, stocks, weights, weekly_cap FROM rules WHERE account = ?").get(account) as { keep_bps: number; stocks: string; weights: string | null; weekly_cap: number } | undefined;
  const ruleLine = () => {
    if (!rule) return "";
    const picked = JSON.parse(rule.stocks) as string[], w = JSON.parse(rule.weights ?? "{}") as Record<string, number>, total = picked.reduce((t, x) => t + (w[x] ?? WEIGHT_DEFAULT), 0);
    return ` Keep ${rule.keep_bps / 100}%, invest ${100 - rule.keep_bps / 100}% into ${picked.map((x) => `${x} ${Math.round(((w[x] ?? WEIGHT_DEFAULT) / total) * 100)}%`).join(", ")}, up to ${dollars(rule.weekly_cap / 1e6)} a week.`;
  };
  perms.forEach((p, i) => {
    if (p.created_at > since && !p.revoked_at) out.push({ key: `rule:${p.hash}:on`, text: `${i ? "Rule changed." : "Rule on."}${ruleLine()}` });
    if (p.revoked_at && p.revoked_at > since && !perms.some((q) => !q.revoked_at)) out.push({ key: `rule:${p.hash}:off`, text: "Rule turned off. Nothing new will be invested." });
  });
  for (const s of db.prepare("SELECT ticker, hash, signature, revoked_at, created_at FROM sell_limits WHERE account = ? AND (created_at > ? OR revoked_at > ?)").all(account, since, since) as { ticker: string; hash: string; signature: string | null; revoked_at: number | null; created_at: number }[]) {
    if (s.signature && !s.revoked_at && s.created_at > since) out.push({ key: `sell:${s.hash}:on`, text: `Selling to rebalance allowed for ${s.ticker}.` });
    if (s.signature && s.revoked_at) out.push({ key: `sell:${s.hash}:off`, text: `Selling ${s.ticker} to rebalance stopped.` });
  }
  for (const e of db.prepare("SELECT key, text FROM telegram_events WHERE account = ? AND at > ? ORDER BY at").all(account, since) as { key: string; text: string }[]) out.push(e);
  for (const d of db.prepare("SELECT tx_hash, log_index, from_address, amount FROM deposits WHERE account = ? AND at > ? ORDER BY at").all(account, since) as { tx_hash: string; log_index: number; from_address: string; amount: number }[])
    out.push({ key: `dep:${d.tx_hash}:${d.log_index}`, text: `Landed: ${usd(d.amount)} from ${d.from_address === POOL?.toLowerCase() ? "a private link" : d.from_address === GIFT ? "a Nest gift box" : short(d.from_address)}.` });
  for (const i of db.prepare("SELECT memo, status, usdc_in, reason, tx_hash, delivered FROM investments WHERE account = ? AND updated_at > ? AND status IN ('confirmed', 'skipped', 'failed') ORDER BY updated_at").all(account, since) as { memo: string; status: string; usdc_in: number; reason: string | null; tx_hash: string | null; delivered: string | null }[])
    out.push({ key: `inv:${i.memo}:${i.status}`, text: i.status === "confirmed" ? `Invested ${usd(i.usdc_in)}: ${bought(i.delivered)}. ${BASESCAN}/tx/${i.tx_hash}` : `Not invested: ${i.reason ?? "kept as USDC."}` });
  for (const r of db.prepare("SELECT memo, status, ticker, units, proceeds, reason, tx_hash, delivered FROM rebalances WHERE account = ? AND updated_at > ? AND status IN ('done', 'skipped', 'failed') ORDER BY updated_at").all(account, since) as { memo: string; status: string; ticker: string; units: number; proceeds: number | null; reason: string | null; tx_hash: string | null; delivered: string | null }[])
    out.push({ key: `reb:${r.memo}:${r.status}`, text: r.status !== "done" ? `Not rebalanced: ${r.reason ?? "nothing was sold."}`
      : r.delivered ? `Rebalanced: sold ${(r.units / 1e8).toFixed(5)} ${r.ticker}c for ${usd(r.proceeds ?? 0)}, bought ${bought(r.delivered)}. ${BASESCAN}/tx/${r.tx_hash}` : "Rebalanced on Base." });
  return out;
}

/** Sends each linked chat what it hasn't had yet. A chat that blocked the bot is unlinked; any other failure waits for the next round. */
async function notify() {
  for (const c of db.prepare("SELECT account, chat_id, linked_at FROM telegram_chats").all() as { account: string; chat_id: string; linked_at: number }[]) {
    for (const e of eventsFor(c.account, c.linked_at)) {
      const key = `${c.chat_id}:${e.key}`;
      if (db.prepare("SELECT 1 FROM telegram_sent WHERE key = ?").get(key)) continue;
      try {
        await say(c.chat_id, e.text);
        db.prepare("INSERT OR IGNORE INTO telegram_sent (key, sent_at) VALUES (?, ?)").run(key, Date.now());
      } catch (err) {
        if (err instanceof BotError && err.code === 403) telegramUnlink({ chatId: c.chat_id }); // blocked: stop writing to it
        else console.error(new Date().toISOString(), `telegram ${short(c.account)}:`, err instanceof Error ? err.message : err);
        break; // this chat waits for the next round; the others go on
      }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!TOKEN) { console.error("Set TELEGRAM_BOT_TOKEN (in telegram.env)."); process.exit(1); }
  const me = await call<{ username: string }>("getMe", {});
  setState("telegram_bot", me.username); // the app offers Connect Telegram once this is set
  await call("setMyCommands", { commands: [
    { command: "balance", description: "Your USDC and stocks" },
    { command: "status", description: "Your rule, this week, last payment and buy" },
    { command: "stop", description: "Disconnect from Nest" },
  ] });
  console.log(`bot @${me.username} live`);
  if (ONCE) { await updates(); await notify(); process.exit(0); }
  let lastMoves = 0;
  for (;;) {
    try {
      await updates();
      if (Date.now() - lastMoves > 30_000) { lastMoves = Date.now(); await moves().catch((e) => console.error(new Date().toISOString(), "moves:", e instanceof Error ? e.message : e)); }
      await notify();
    }
    catch (e) { console.error(new Date().toISOString(), e instanceof Error ? e.message : e); await new Promise((r) => setTimeout(r, 5_000)); }
  }
}
