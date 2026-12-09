// End to end, the Telegram bot: the real bot process (src/lib/telegram.ts, a fresh process each tick) against a local
// stand-in for Telegram's Bot API, on a throwaway database. A good code links, an expired or used one doesn't, only
// what happens after linking is sent, each event once (also across restarts), a blocked chat is unlinked, /stop
// unlinks. Nothing leaves this machine.
// Run: node contracts/script/telegram-e2e.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;
process.env.DATABASE_FILE = join(mkdtempSync(join(tmpdir(), "nest-telegram-")), "nest.db");
const { getDb, telegramCode } = await import(`${root}src/lib/db.ts`);
let ok = true;
const check = (name, pass, note = "") => { console.log(`${pass ? "ok      " : "FAILED  "} ${name}${note ? " - " + note : ""}`); ok &&= !!pass; };

// The stand-in: queued updates for getUpdates, every sendMessage recorded, chat 222 has blocked the bot.
let queue = [], sent = [], nextId = 1, commands = [];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const method = req.url.split("/").pop(), b = body ? JSON.parse(body) : {};
    const reply = (x) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(x)); };
    if (method === "getMe") return reply({ ok: true, result: { username: "nest_test_bot" } });
    if (method === "setMyCommands") { commands = b.commands; return reply({ ok: true, result: true }); }
    if (method === "getUpdates") { const out = queue.filter((u) => u.update_id >= (b.offset ?? 0)); return reply({ ok: true, result: out }); }
    if (method === "sendMessage") {
      if (String(b.chat_id) === "222") return reply({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" });
      sent.push({ chat: String(b.chat_id), text: b.text });
      return reply({ ok: true, result: {} });
    }
    reply({ ok: false, error_code: 404, description: "no such method" });
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const env = { ...process.env, TELEGRAM_BOT_TOKEN: "test", TELEGRAM_API: `http://127.0.0.1:${server.address().port}` };
// Async, so this process's stand-in server can answer the bot while it runs.
const bot = () => new Promise((resolve, reject) => {
  const p = spawn("node", ["src/lib/telegram.ts", "--once"], { cwd: root, env });
  let out = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  p.on("close", (code) => (code === 0 ? resolve(out) : (console.log(out), reject(new Error("the bot stopped with an error")))));
});
const say = (chat, text) => queue.push({ update_id: nextId++, message: { text, chat: { id: chat, type: "private" } } });
const tick = () => bot();
const db = getDb(), A = "0x00000000000000000000000000000000000000aa", B = "0x00000000000000000000000000000000000000bb";
const deposit = (account, tx, amount, at) => db.prepare("INSERT INTO deposits (tx_hash, log_index, account, from_address, amount, block_number, at) VALUES (?, 0, ?, ?, ?, 1, ?)").run(tx, account, "0x00000000000000000000000000000000000000c1", amount, at);

// 1. A payment from before linking, then the user links with a fresh code.
deposit(A, "0xold", 5_000_000, Date.now() - 60_000);
say(111, `/start ${telegramCode(A)}`);
await tick();
check("the bot records its name for the app", (db.prepare("SELECT value FROM state WHERE key = 'telegram_bot'").get() ?? {}).value === "nest_test_bot");
check("a good code links the chat to the account", (db.prepare("SELECT chat_id FROM telegram_chats WHERE account = ?").get(A) ?? {}).chat_id === "111");
check("and the bot says so", sent.some((m) => m.chat === "111" && /^Connected to Nest/.test(m.text)));
check("nothing from before linking is sent", !sent.some((m) => /\$5\.00/.test(m.text)));

// 2. New money lands and is invested: two lines, each once, also after a restart.
deposit(A, "0xnew", 2_000_000, Date.now() + 1);
db.prepare("INSERT INTO investments (memo, account, deposit_tx, deposit_log, usdc_in, legs, status, tx_hash, delivered, created_at, updated_at) VALUES ('m1', ?, '0xnew', 0, 500000, '[]', 'confirmed', '0xbuy', ?, ?, ?)")
  .run(A, JSON.stringify([{ stock: "0xb20000000000000000000078ee7ce2fE4908108C", usdcIn: "500000", stockOut: "375000" }]), Date.now(), Date.now() + 1);
await tick();
check("the new payment is sent", sent.filter((m) => m.chat === "111" && /^Landed: \$2\.00/.test(m.text)).length === 1);
check("and what it bought, with the transaction", sent.filter((m) => m.chat === "111" && /^Invested \$0\.50: 0\.00375 NVDAc\. https:\/\/basescan\.org\/tx\/0xbuy/.test(m.text)).length === 1, sent.at(-1)?.text);
await tick(); await tick();
check("a restart sends nothing twice", sent.filter((m) => m.chat === "111" && /^(Landed: \$2|Invested)/.test(m.text)).length === 2);

// 3. /balance reads Base now (this account holds nothing: a read-only call to Base); /status reads the rule and records.
db.prepare("INSERT INTO accounts (address, team, created_at) VALUES (?, 0, ?)").run(A, Date.now());
db.prepare("INSERT INTO rules (account, keep_bps, stocks, weights, weekly_cap, updated_at) VALUES (?, 8000, '[\"NVDA\",\"ANT\"]', '{\"NVDA\":8,\"ANT\":2}', 20000000, ?)").run(A, Date.now());
db.prepare("INSERT INTO permissions (hash, account, permission, signature, created_at) VALUES ('p1', ?, '{}', '0x01', ?)").run(A, Date.now());
say(111, "/balance"); say(111, "/status@nest_test_bot"); say(999, "/status");
await tick();
const reply = (chat, re) => sent.find((m) => m.chat === chat && re.test(m.text))?.text ?? "";
check("the bot lists its commands in Telegram's menu", commands.map((c) => c.command).join(",") === "balance,status,stop");
check("/balance: USDC, stocks and the total", /^Nest 0x0000…00aa\nUSDC 0\.00\nNo stocks yet\.\nTotal \$0\.00$/.test(reply("111", /USDC/)), JSON.stringify(reply("111", /USDC/)));
const st = reply("111", /^Nest .*\nRule/);
check("/status: the rule, this week, selling, last payment and buy", /Rule: keep 80%, invest 20% into NVDA 80%, ANT 20%/.test(st) && /This week: \$0\.50 of \$20\.00 invested/.test(st) && /Selling to rebalance: off/.test(st) && /Last payment: \$2\.00/.test(st) && /Last buy: \$0\.50/.test(st), JSON.stringify(st));
check("a chat that isn't connected is told how to connect", /not connected to a Nest/.test(reply("999", /./)));

// 4. A used code and an expired code link nothing.
const used = telegramCode(B);
say(333, `/start ${used}`);
await tick();
say(444, `/start ${used}`);
db.prepare("INSERT INTO telegram_links (code, account, expires_at) VALUES ('Expired23456', ?, ?)").run(B, Date.now() - 1);
say(555, "/start Expired23456");
await tick();
check("a used code links nothing", !db.prepare("SELECT 1 FROM telegram_chats WHERE chat_id = '444'").get() && sent.some((m) => m.chat === "444" && /expired or was used/.test(m.text)));
check("an expired code links nothing", !db.prepare("SELECT 1 FROM telegram_chats WHERE chat_id = '555'").get());

// 5. A chat that blocked the bot is unlinked; /stop unlinks.
db.prepare("UPDATE telegram_chats SET chat_id = '222' WHERE account = ?").run(B);
deposit(B, "0xb1", 1_000_000, Date.now() + 1);
await tick();
check("a chat that blocked the bot is unlinked", !db.prepare("SELECT 1 FROM telegram_chats WHERE account = ?").get(B));
say(111, "/stop");
await tick();
check("/stop unlinks the chat", !db.prepare("SELECT 1 FROM telegram_chats WHERE account = ?").get(A) && sent.some((m) => m.chat === "111" && m.text === "Disconnected from Nest."));

server.close();
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
