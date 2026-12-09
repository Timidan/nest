// Runs the real operator end to end on a local test chain, as a fresh process for every tick, with its database in a
// file. Each tick is therefore a restart: whatever the operator knows, it knows from the file and from the chain.
// It proves the things that must never happen: a payment bought twice, a buy first sent after a turn-off, two
// transactions competing for one nonce, a permission left usable after the user turned it off.
//
// Coinbase's stock tokens cannot run on a local chain, so the router and the permission manager here are stand-ins
// (contracts/test/OperatorChain.sol) that keep the same state the operator settles on. The operator code is the real one.
// The key is made here, lives only in this run and holds test ether. Nothing touches Base.
//
// Usage:  (cd contracts && forge build)
//         anvil --port 8599 --chain-id 8453 --base-fee 100000 --silent &
//         BASE_RPC_URL=http://127.0.0.1:8599 node contracts/script/recover.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { concat, createWalletClient, encodeFunctionData, http, keccak256, parseAbi, parseEther, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.BASE_RPC_URL ?? "")) { console.error("Point BASE_RPC_URL at a local anvil chain. This script sends transactions and must never run against Base."); process.exit(1); }
const artifact = (name) => JSON.parse(readFileSync(new URL(`../out/OperatorChain.sol/${name}.json`, import.meta.url)));
const env = { ...process.env, DATABASE_FILE: join(mkdtempSync(join(tmpdir(), "nest-recover-")), "nest.db"), OPERATOR_KEY: generatePrivateKey(), NEXT_PUBLIC_BUILDER_CODE: "bc_test" };
const IMPATIENT = { NOT_MINED_AFTER_MS: "1500" }; // for the one case that waits out a stuck transaction: 1.5 seconds stands in for half an hour
process.env.DATABASE_FILE = env.DATABASE_FILE;
const { publicClient, RPC, SPM, USDC, routerAbi, spmAbi, ruleData, builderSuffix } = await import("../../src/lib/chain.ts");
const { getDb } = await import("../../src/lib/db.ts");

const rpc = (method, params = []) => publicClient.request({ method, params });
const operator = privateKeyToAccount(env.OPERATOR_KEY), setup = privateKeyToAccount(generatePrivateKey());
const wallet = (account) => createWalletClient({ account, chain: base, transport: http(RPC) });
for (const a of [operator.address, setup.address]) await rpc("anvil_setBalance", [a, toHex(parseEther("1"))]);
await rpc("anvil_mine", ["0x10"]);
// The stand-in permission manager sits at the real one's address; the stand-in router is deployed and named to the operator.
await rpc("anvil_setCode", [SPM, artifact("FakeManager").deployedBytecode.object]);
const deployed = await publicClient.waitForTransactionReceipt({ hash: await wallet(setup).deployContract({ abi: artifact("FakeRouter").abi, bytecode: artifact("FakeRouter").bytecode.object, args: [SPM] }) });
env.NEXT_PUBLIC_ROUTER = deployed.contractAddress;
await rpc("anvil_mine", ["0x28"]); // age the chain, so its safe block already contains the stand-ins
const ROUTER = deployed.contractAddress;

const db = getDb();
let ok = true, log = "";
const check = (name, pass, note = "") => { console.log(`${pass ? "ok      " : "FAILED  "} ${name}${note ? " - " + note : ""}`); ok &&= !!pass; };
/** One tick of the real operator, in a process of its own. */
const tick = (more = {}) => { const r = spawnSync("node", ["src/lib/operator.ts", "--once"], { cwd: new URL("../..", import.meta.url).pathname, env: { ...env, ...more }, encoding: "utf8" }); log = r.stdout + r.stderr; if (r.status !== 0) { console.log(log); throw new Error("the operator stopped with an error"); } };
const automine = (on) => rpc("evm_setAutomine", [on]), mine = () => rpc("evm_mine");
const nonce = (blockTag) => publicClient.getTransactionCount({ address: operator.address, blockTag });
const memo = (label) => keccak256(toHex(label));
const status = (label) => db.prepare("SELECT status FROM investments WHERE memo = ?").get(memo(label))?.status;
const reason = (label) => db.prepare("SELECT reason FROM investments WHERE memo = ?").get(memo(label))?.reason;
const invested = (label) => publicClient.readContract({ address: ROUTER, abi: routerAbi, functionName: "invested", args: [memo(label)] });
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = () => rpc("anvil_mine", ["0x28"]); // 40 more blocks: what is at the tip now becomes part of the chain's safe block

const account = "0x00000000000000000000000000000000000000aa", now = Date.now();
db.prepare("INSERT INTO accounts (address, team, created_at) VALUES (?, 1, ?)").run(account, now);
db.prepare("INSERT INTO rules (account, keep_bps, stocks, weekly_cap, updated_at) VALUES (?, 8000, '[\"NVDA\"]', 20000000, ?)").run(account, now);
const struct = (salt) => ({ account, spender: ROUTER, token: USDC, allowance: "20000000", period: 604800, start: 0, end: 281474976710655, salt, extraData: ruleData(["0xb20000000000000000000078ee7ce2fE4908108C"], 8000, [5]) });
const forChain = (p) => ({ ...p, allowance: BigInt(p.allowance), salt: BigInt(p.salt) });
/** The account's rule is signed again: the old permission is retired (as the save route does) and this one is live. */
let live, n = 0;
const sign = (approveNow = false) => {
  if (live) db.prepare("UPDATE permissions SET revoked_at = ? WHERE hash = ?").run(Date.now(), live.hash);
  const p = struct(String(++n)); live = { hash: `perm${n}`, p };
  db.prepare("INSERT INTO permissions (hash, account, permission, signature, created_at, created_block, watched) VALUES (?, ?, ?, '0x01', ?, 0, 1)").run(live.hash, account, JSON.stringify(p), Date.now());
  return approveNow ? wallet(setup).writeContract({ address: SPM, abi: spmAbi, functionName: "approveWithSignature", args: [forChain(p), "0x01"] }).then((hash) => publicClient.waitForTransactionReceipt({ hash })) : null;
};
/** What the turn-off route does to the database, with nothing marked as already revoked. */
const turnOff = () => { db.prepare("UPDATE permissions SET revoked_at = ? WHERE hash = ?").run(Date.now(), live.hash); db.prepare("UPDATE investments SET status = 'skipped' WHERE account = ? AND status = 'pending' AND permission = ?").run(account, live.hash); };
const isRevoked = (p) => publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "isRevoked", args: [forChain(p)] });
const legs = '[{"ticker":"NVDA","usdcIn":1000000}]';
/** A payment the planner has turned into a buy to make. */
const planned = (label) => db.prepare(`INSERT INTO investments (memo, deposit_tx, deposit_log, account, usdc_in, legs, status, permission, created_at, updated_at)
  VALUES (?, ?, 0, ?, 1000000, ?, 'pending', ?, ?, ?)`).run(memo(label), label, account, legs, live.hash, Date.now(), Date.now());
/** A buy the operator signed and recorded, and then stopped before broadcasting. */
const recordedNotSent = async (label) => {
  const data = concat([encodeFunctionData({ abi: routerAbi, functionName: "invest", args: [forChain(live.p), [{ pool: ROUTER, usdcIn: 1_000_000n, minOut: 1n }], memo(label)] }), builderSuffix("bc_test")]);
  const raw = await wallet(operator).signTransaction(await wallet(operator).prepareTransactionRequest({ to: ROUTER, data, nonce: await nonce("latest") }));
  db.prepare(`INSERT INTO investments (memo, deposit_tx, deposit_log, account, usdc_in, legs, status, tx_hash, raw_tx, nonce, permission, created_at, updated_at)
    VALUES (?, ?, 0, ?, 1000000, ?, 'sent', ?, ?, ?, ?, ?, ?)`).run(memo(label), label, account, legs, keccak256(raw), raw, await nonce("latest"), live.hash, Date.now(), Date.now());
  return raw;
};

// 1. A first payment under a new rule: the permission must be approved on chain before the buy.
sign(); planned("first");
tick();
check("first payment: the approval goes out alone", (await nonce("latest")) === 1 && status("first") === "pending");
tick();
check("first payment: then the buy", (await nonce("latest")) === 2 && status("first") === "sent" && (await invested("first")));
tick();
check("first payment: confirmed from what the chain says", status("first") === "confirmed" && (await nonce("latest")) === 2);

// 2. The same payment can never be bought twice, even if our own records are wrong.
db.prepare("UPDATE investments SET status = 'pending' WHERE memo = ?").run(memo("first"));
tick();
check("never twice: the router refuses a second buy of the same payment", status("first") === "skipped" && reason("first") === "This payment was already invested." && (await nonce("latest")) === 2, "nothing was sent");

// 3. The operator stopped after recording a buy and before broadcasting it. The rule is still on.
await recordedNotSent("lost");
tick();
check("recorded, never sent, rule on: sent once after the restart", (await invested("lost")) && (await nonce("latest")) === 3);
tick();
check("recorded, never sent, rule on: confirmed", status("lost") === "confirmed");

// 4. A buy is sitting in the mempool when the operator restarts, with another payment waiting behind it.
await automine(false);
planned("queued"); tick();
planned("behind"); tick();
check("in the mempool at restart: left alone, nothing sent on top of it", status("queued") === "sent" && status("behind") === "pending" && (await nonce("pending")) === 4 && (await nonce("latest")) === 3);
// 5. Base's node forgets the transaction (the "missing hash"): the operator still has its bytes and sends them again.
await rpc("anvil_dropTransaction", [db.prepare("SELECT tx_hash FROM investments WHERE memo = ?").get(memo("queued")).tx_hash]);
check("dropped by the node: gone from the mempool", (await nonce("pending")) === 3);
tick();
check("dropped by the node: the same transaction is sent again, and nothing else", (await nonce("pending")) === 4 && status("queued") === "sent" && status("behind") === "pending");
await mine(); tick();
check("in the mempool at restart: confirmed once mined, and the next buy goes out", status("queued") === "confirmed" && status("behind") === "sent" && (await nonce("pending")) === 5);
await mine(); tick();
check("in the mempool at restart: the payment behind it is confirmed too", status("behind") === "confirmed" && (await nonce("latest")) === 5);
await automine(true);

// 6. The user turns the rule off. A buy for it was recorded but never broadcast.
const never = await recordedNotSent("never");
turnOff();
tick();
check("turn-off, buy never sent: the buy is not sent; an empty transaction takes its nonce", !(await invested("never")) && (await nonce("latest")) === 6);
tick();
check("turn-off, buy never sent: the buy is closed and the revoke goes out", status("never") === "failed" && (await isRevoked(live.p)) && (await nonce("latest")) === 7, "revoked on chain");
tick();
check("turn-off, buy never sent: not recorded as done while the revoke is only at the tip", !db.prepare("SELECT revoke_tx FROM permissions WHERE hash = ?").get(live.hash).revoke_tx);
await safe(); tick();
const revokeTx = db.prepare("SELECT revoke_tx FROM permissions WHERE hash = ?").get(live.hash).revoke_tx;
check("turn-off, buy never sent: recorded as revoked once Base's safe block shows it", /^0x[0-9a-f]{64}$/.test(revokeTx ?? ""));
check("turn-off, buy never sent: its bytes are refused from then on", await publicClient.sendRawTransaction({ serializedTransaction: never }).then(() => false, () => true));

// 7. The user turns the rule off while a buy is already in the mempool: it was on its way, and completes exactly once.
await sign(true); await automine(false);
planned("onway"); tick();
turnOff();
tick(); tick();
check("turn-off, buy on its way: nothing is sent on top of it", (await nonce("pending")) === 8 && (await nonce("latest")) === 7 && status("onway") === "sent");
await mine(); tick();
check("turn-off, buy on its way: it completes once, then the revoke goes out", status("onway") === "confirmed" && (await nonce("pending")) === 9 && !(await isRevoked(live.p)));
tick(); tick();
check("turn-off, buy on its way: the revoke is not sent twice", (await nonce("pending")) === 9);
await mine(); await safe(); tick();
check("turn-off, buy on its way: revoked on chain and recorded", (await isRevoked(live.p)) && (await nonce("latest")) === 9 && !!db.prepare("SELECT revoke_tx FROM permissions WHERE hash = ?").get(live.hash).revoke_tx);

// 8. A buy sits in the mempool and is never mined. Its nonce is taken by an empty transaction; the payment is then
//    bought by a fresh transaction, once.
await automine(true); await sign(true); await automine(false);
planned("stuck"); tick();
const stuckTx = db.prepare("SELECT tx_hash FROM investments WHERE memo = ?").get(memo("stuck")).tx_hash;
tick(IMPATIENT); await later(1700); tick(IMPATIENT);
check("stuck in the mempool: outbid by an empty transaction", (await nonce("pending")) === 10 && !/was refused|underpriced/i.test(log));
await mine(); tick();
check("stuck in the mempool: the old transaction is dead, the payment is tried again", !(await publicClient.getTransactionReceipt({ hash: stuckTx }).then(() => true, () => false)) && status("stuck") === "sent" && (await nonce("pending")) === 11);
await mine(); tick();
check("stuck in the mempool: bought once", status("stuck") === "confirmed" && (await invested("stuck")) && (await nonce("latest")) === 11);
await automine(true);

console.log(ok ? "\nPASS: across restarts, nothing is bought twice, nothing is first sent after a turn-off, nothing competes for a nonce, and a turned-off permission is revoked on chain." : `\nFAIL\n${log}`);
process.exit(ok ? 0 : 1);
