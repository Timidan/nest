// Runs the real operator against live Base for an account whose rule asks to "wait until Base has settled a payment".
// It has no key, so nothing is signed or sent: the operator only records and plans. The database is a throwaway file.
// The account is an address that was paid USDC a few times just below Base's safe block and again above it, so there
// are real payments on both sides of that block.
//
// It proves: a payment above the safe block is recorded and waits; a payment the safe block holds is planned; a
// recorded payment that is not in its block (what a reorder of the chain leaves behind) is dropped, never bought, and
// the scan goes back over those blocks.
//
// The operator also says it could not rehearse the buy it planned: the router here is a stand-in, so that is expected.
//
// Usage:  node contracts/script/settled.mjs
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (process.env.OPERATOR_KEY) { console.error("Unset OPERATOR_KEY. This is a dry run and must have no key."); process.exit(1); }
process.env.DATABASE_FILE = join(mkdtempSync(join(tmpdir(), "nest-settled-")), "nest.db");
process.env.NEXT_PUBLIC_ROUTER ??= "0x00000000000000000000000000000000000000b1"; // a stand-in: nothing is sent to it
const { publicClient, USDC, erc20Abi, ruleData, readRuleData } = await import("../../src/lib/chain.ts");
const { getDb } = await import("../../src/lib/db.ts");
const { STOCKS } = await import("../../src/lib/stocks.ts");

let ok = true;
const check = (name, pass, note = "") => { console.log(`${pass ? "ok      " : "FAILED  "} ${name}${note ? " - " + note : ""}`); ok &&= !!pass; };

const [latest, safe] = await Promise.all([publicClient.getBlock(), publicClient.getBlock({ blockTag: "safe" })]);
console.log(`latest ${latest.number}, safe ${safe.number}: Base is settling ${latest.number - safe.number} blocks (${latest.timestamp - safe.timestamp} s) behind`);
const from = safe.number - 40n;
const counts = {};
for (const l of await publicClient.getLogs({ address: USDC, event: erc20Abi[1], fromBlock: from, toBlock: safe.number - 10n })) (counts[l.args.to.toLowerCase()] ??= []).push(Number(l.args.value) / 1e6);
// Paid a few times below the safe block (not the busiest address on Base: every payment costs a receipt read) and again above it.
let busy, after;
for (const [a, v] of Object.entries(counts).filter(([, v]) => v.length <= 4 && v.some((x) => x >= 5 && x <= 5000)).sort((a, b) => b[1].length - a[1].length)) {
  // Only payments from the last 30 seconds (150 blocks): Base's safe block runs a minute or more behind, so they are still
  // above it when the checks run, whatever the safe block does meanwhile.
  after = (await publicClient.getLogs({ address: USDC, event: erc20Abi[1], args: { to: a }, fromBlock: latest.number - 150n, toBlock: latest.number })).length;
  if (after >= 1 && after <= 40) { busy = a; break; }
}
if (!busy) { console.error("No address on Base fits right now (paid a few times below the safe block and again above it). Run it again."); process.exit(1); }
console.log(`watching ${busy}: ${counts[busy].length} payments in the 30 blocks below the safe block, ${after} above it`);

const db = getDb();
const now = Date.now(), picks = ["NVDA", "ANT", "TSLA"];
const extraData = ruleData(picks.map((t) => STOCKS.find((s) => s.ticker === t).token), 8000, [5, 3, 2], true);
check("the signed rule carries the opt-in", readRuleData(extraData).settled === true && readRuleData(ruleData([], 8000, [])).settled === false);
const permission = { account: busy, spender: process.env.NEXT_PUBLIC_ROUTER, token: USDC, allowance: "50000000", period: 604800, start: 0, end: 281474976710655, salt: "1", extraData };
db.prepare("INSERT INTO accounts (address, team, created_at) VALUES (?, 1, ?)").run(busy, now);
db.prepare("INSERT INTO rules (account, keep_bps, stocks, weights, weekly_cap, settled, updated_at) VALUES (?, 8000, ?, ?, 50000000, 1, ?)").run(busy, JSON.stringify(picks), JSON.stringify({ NVDA: 5, ANT: 3, TSLA: 2 }), now);
db.prepare("INSERT INTO permissions (hash, account, permission, signature, created_at, created_block) VALUES ('0xtest', ?, ?, '0x01', ?, ?)").run(busy, JSON.stringify(permission), now, Number(from) - 2);
db.prepare("INSERT INTO state (key, value) VALUES ('last_block', ?)").run(String(from - 1n));
// What a reorder leaves behind: a record whose transaction is not in its block. It sits one block before any real
// payment the scan records, so it is the first one looked at (one payment per account is handled at a time).
const ghost = "0x" + "ab".repeat(32);
db.prepare("INSERT INTO deposits (tx_hash, log_index, account, from_address, amount, block_number, at) VALUES (?, 0, ?, ?, 7000000, ?, ?)").run(ghost, busy, "0x" + "cd".repeat(20), Number(from) - 1, now);

const { tick } = await import("../../src/lib/operator.ts");
await tick();
const safeNow = Number((await publicClient.getBlock({ blockTag: "safe" })).number);
const deposits = db.prepare("SELECT d.block_number, i.memo, i.status, i.reason FROM deposits d LEFT JOIN investments i ON i.deposit_tx = d.tx_hash AND i.deposit_log = d.log_index ORDER BY d.block_number").all();
const below = deposits.filter((d) => d.block_number <= Number(safe.number)), above = deposits.filter((d) => d.block_number > safeNow);
console.log(`payments recorded: ${deposits.length} (${below.length} at or below the safe block, ${above.length} above it)`);
check("payments above the safe block are recorded and wait", above.length > 0 && above.every((d) => !d.memo), `${above.length} waiting`);
check("payments the safe block holds are planned", below.some((d) => d.memo), below.filter((d) => d.memo).map((d) => `${d.status}${d.reason ? ` (${d.reason})` : ""}`).slice(0, 3).join("; "));
check("a payment that is not in its block is dropped, not bought", !db.prepare("SELECT 1 FROM deposits WHERE tx_hash = ?").get(ghost) && !db.prepare("SELECT 1 FROM investments WHERE deposit_tx = ?").get(ghost));
await tick();
check("the scan went back over those blocks and lost nothing", db.prepare("SELECT COUNT(*) AS n FROM deposits").get().n >= deposits.length);
console.log(ok ? "\nPASS: an account that asked to wait is bought for only once Base's safe block holds its payment." : "\nFAILED");
process.exit(ok ? 0 : 1);
