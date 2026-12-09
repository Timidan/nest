// End to end on a local chain, rebalancing with a sell limit: the real operator approves the limit, plans a sale from
// fresh Chainlink prices, learns the proceeds from a rehearsal, sends one rebalance, settles it from done(memo) in a
// later process (also while it still sits in the mempool), never sends it twice, and cancels the limit on chain when
// the user stops selling. Limits are reserved before the wallet signs them, so a mix change or a stop mid-signing, or
// a signed limit Nest never reserved, ends with that limit cancelled on chain; a new one waits for Base's safe block.
// Coinbase's stock tokens cannot run on a local chain, so the manager, Multicall3, the stock tokens, their Chainlink
// feeds and the rebalancer are stand-ins (contracts/test/OperatorChain.sol). Each tick is a fresh operator process on
// one shared database.
// Run: anvil --port 8598 --chain-id 8453 --silent &
//      (cd contracts && forge build) && BASE_RPC_URL=http://127.0.0.1:8598 node contracts/script/rebalance-e2e.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWalletClient, http, parseAbi, parseEther, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(RPC)) { console.error("Point BASE_RPC_URL at a local anvil chain. This script sends transactions."); process.exit(1); }
const root = new URL("../..", import.meta.url).pathname;
process.env.DATABASE_FILE = join(mkdtempSync(join(tmpdir(), "nest-rebalance-")), "nest.db");
const { publicClient: client, USDC, SPM, ruleData, mixData, rebalancerAbi } = await import(`${root}src/lib/chain.ts`);
const { getDb, stopSelling, reserveSellLimits, activateSellLimit, sellingGen } = await import(`${root}src/lib/db.ts`);
const { STOCKS } = await import(`${root}src/lib/stocks.ts`);
const art = (file, name) => JSON.parse(readFileSync(`${root}contracts/out/${file}/${name}.json`, "utf8"));
const rpc = (method, params = []) => client.request({ method, params });
let ok = true;
const check = (name, pass, note = "") => { console.log(`${pass ? "ok      " : "FAILED  "} ${name}${note ? " - " + note : ""}`); ok &&= !!pass; };

const DEPLOYER = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // anvil's first test key
const OPERATOR = generatePrivateKey();
const W = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d").address.toLowerCase(); // the user's Nest wallet
const deployer = createWalletClient({ account: privateKeyToAccount(DEPLOYER), chain: base, transport: http(RPC) });
const [NVDA, MSFT] = ["NVDA", "MSFT"].map((t) => STOCKS.find((s) => s.ticker === t));
const tuple = "(address,address,address,uint160,uint48,uint48,uint48,uint256,bytes)";
const managerAbi = parseAbi([`function isRevoked(${tuple} p) view returns (bool)`, `function isApproved(${tuple} p) view returns (bool)`]);

// 1. The local chain: the wallet holds 1 NVDAc and no MSFTc, both priced at $150 by fresh feeds.
for (const [addr, file, name] of [[USDC, "PrivatePool.t.sol", "TestUSDC"], [SPM, "OperatorChain.sol", "FakeManager"], ["0xcA11bde05977b3631167028862bE2a173976CA11", "OperatorChain.sol", "FakeMulticall3"],
  [NVDA.token, "OperatorChain.sol", "FakeHeldStock"], [MSFT.token, "OperatorChain.sol", "FakeStockAndPool"], [NVDA.navFeed, "OperatorChain.sol", "FakeFreshFeed"], [MSFT.navFeed, "OperatorChain.sol", "FakeFreshFeed"]])
  await rpc("anvil_setCode", [addr, art(file, name).deployedBytecode.object]);
await rpc("anvil_setBalance", [privateKeyToAccount(OPERATOR).address, toHex(parseEther("1"))]);
const deploy = async (name, args) => (await client.waitForTransactionReceipt({ hash: await deployer.deployContract({ abi: art("OperatorChain.sol", name).abi, bytecode: art("OperatorChain.sol", name).bytecode.object, args }) })).contractAddress;
const router = await deploy("FakeRouter", [SPM]), reb = await deploy("FakeRebalancer", [SPM]);
await rpc("anvil_mine", ["0x28"]);

// 2. The user's rule (NVDA and MSFT, equal weights).
const db = getDb(), now = Date.now(), mix = mixData(["NVDA", "MSFT"], [5, 5]).toLowerCase(), mixB = mixData(["NVDA", "MSFT"], [9, 1]).toLowerCase();
db.prepare("INSERT INTO accounts (address, team, created_at) VALUES (?, 1, ?)").run(W, now);
db.prepare("INSERT INTO rules (account, keep_bps, stocks, weights, weekly_cap, updated_at) VALUES (?, 8000, '[\"NVDA\",\"MSFT\"]', '{\"NVDA\":5,\"MSFT\":5}', 20000000, ?)").run(W, now);
const rulePerm = { account: W, spender: router, token: USDC, allowance: "20000000", period: 604800, start: 0, end: 281474976710655, salt: "1", extraData: ruleData([NVDA.token, MSFT.token], 8000, [5, 5]) };
db.prepare("INSERT INTO permissions (hash, account, permission, signature, created_at, created_block, watched) VALUES ('perm1', ?, ?, '0x01', ?, 0, 1)").run(W, JSON.stringify(rulePerm), now);

const env = { ...process.env, BASE_RPC_URL: RPC, NEXT_PUBLIC_ROUTER: router, NEXT_PUBLIC_REBALANCER: reb, NEXT_PUBLIC_BUILDER_CODE: "bc_test", OPERATOR_KEY: OPERATOR, REBALANCE_RECHECK_MS: "0" };
const operator = () => { const r = spawnSync("node", ["src/lib/operator.ts", "--once"], { cwd: root, env, encoding: "utf8" }); if (r.status !== 0) { console.log(r.stdout, r.stderr); throw new Error("the operator stopped with an error"); } return r.stdout + r.stderr; };
const rows = () => db.prepare("SELECT memo, ticker, units, buys, status, reason, proceeds, delivered, tx_hash FROM rebalances WHERE account = ? ORDER BY created_at").all(W);
const rebalancedLogs = async () => (await client.getContractEvents({ address: reb, abi: rebalancerAbi, eventName: "Rebalanced", fromBlock: 0n })).length;
const limitOf = (salt, extraData = mix) => ({ account: W, spender: reb, token: NVDA.token, allowance: "50000000", period: 604800, start: 0, end: 281474976710655, salt, extraData });
const asTuple = (p) => [p.account, p.spender, p.token, BigInt(p.allowance), p.period, p.start, p.end, BigInt(p.salt), p.extraData];
const isRevoked = (p) => client.readContract({ address: SPM, abi: managerAbi, functionName: "isRevoked", args: [asTuple(p)] });
const reserve = (hash, permission, m = mix, gen = sellingGen(W)) => reserveSellLimits(W, gen, m, [{ ticker: "NVDA", hash, permission }], 1_000);
const activate = (hash, permission, m = mix) => activateSellLimit(W, hash, "NVDA", permission, "0x01", m, 1_000);
const revokedAtSafe = async () => { operator(); await rpc("anvil_mine", ["0x2"]); operator(); await rpc("anvil_mine", ["0x28"]); operator(); };

// 3. Nest reserves the exact limit (0.5 NVDAc a week under that mix) before the wallet signs it. Unsigned, it is never used.
const limit = limitOf("1");
check("Nest reserves the exact limit before the wallet signs it", reserve("limit1", limit).grants?.length === 1);
operator();
check("an unsigned reservation is never used", rows().length === 0 && !db.prepare("SELECT approved_tx FROM sell_limits WHERE hash = 'limit1'").get().approved_tx);
check("the wallet signs it and it is matched to its reservation", activate("limit1", limit) === null && !!db.prepare("SELECT signature FROM sell_limits WHERE hash = 'limit1'").get().signature);

// 4. First tick after signing: plans the sale (90% of NVDA's $75 excess = $67.50 = 0.45 NVDAc) and approves the limit, alone.
let out = operator();
let r = rows();
check("the operator planned one rebalance: sell 0.45 NVDAc toward MSFT", r.length === 1 && r[0].ticker === "NVDA" && r[0].units === 45_000_000 && r[0].status === "pending", JSON.stringify(r.map((x) => [x.units, x.status])) + (r.length ? "" : out));
check("and approved the sell limit first, alone", !!db.prepare("SELECT approved_tx FROM sell_limits WHERE hash = 'limit1'").get().approved_tx && await client.readContract({ address: SPM, abi: managerAbi, functionName: "isApproved", args: [asTuple(limit)] }));
await rpc("anvil_mine", ["0x2"]);

// 5. Next tick, with Base not mining: it learns the proceeds ($67.50), buys MSFT with 99.5% and sends it. It sits in the mempool.
await rpc("evm_setAutomine", [false]);
out = operator();
r = rows();
check("the rebalance was sent with 99.5% of the proceeds into MSFT", r[0]?.status === "sent" && JSON.parse(r[0].buys)[0]?.ticker === "MSFT" && JSON.parse(r[0].buys)[0]?.usdcIn === "67162500", JSON.stringify(r[0]?.buys) + (r[0]?.status === "sent" ? "" : out));

// 6. A fresh process while it is still unmined (a restart mid-flight): nothing new goes out, the same bytes are re-sent.
operator();
check("a restart while it is unmined sends nothing new", rows().length === 1 && rows()[0].status === "sent" && Number(await rpc("eth_getTransactionCount", [privateKeyToAccount(OPERATOR).address, "pending"])) === 2);
await rpc("evm_setAutomine", [true]);
await rpc("anvil_mine", ["0x2"]);

// 7. Settled from done(memo): what it sold for and what it bought, from the rebalancer's events. Never twice.
for (let i = 0; i < 3 && rows()[0].status !== "done"; i++) { operator(); await rpc("anvil_mine", ["0x2"]); }
r = rows();
check("settled as done from done(memo), with the proceeds and the MSFT bought", r[0].status === "done" && r[0].proceeds === 67_500_000 && JSON.parse(r[0].delivered)[0]?.usdcIn === "67162500", JSON.stringify([r[0].status, r[0].proceeds, r[0].delivered]));
check("the rebalancer recorded its memo", await client.readContract({ address: reb, abi: rebalancerAbi, functionName: "done", args: [r[0].memo] }));
operator(); await rpc("anvil_mine", ["0x2"]); operator();
check("more ticks add nothing: one rebalance this week, one on chain", rows().length === 1 && (await rebalancedLogs()) === 1);

// 8. One mix at a time: nothing new is reserved while this limit is live under another mix.
check("a reservation under a different mix is refused while this one is live", /mix changed/.test(reserve("other", limitOf("2", mixB), mixB).error ?? ""));

// 9. The user stops selling: Nest stops at once, the operator cancels the limit on chain, and only once Base's safe
// block shows it revoked may anything new be reserved.
stopSelling(W, "stopped");
check("right after stopping, a new reservation waits for the cancel", /still being cancelled/.test(reserve("limit2", limitOf("2")).error ?? ""));
operator();
await rpc("anvil_mine", ["0x2"]);
check("the operator sent the revoke through the rebalancer", await isRevoked(limit));
operator();
check("before the safe block holds the revoke, a new reservation still waits", /still being cancelled/.test(reserve("limit2", limitOf("2")).error ?? ""));
await rpc("anvil_mine", ["0x28"]);
operator();
check("once it does, the limit is recorded as cancelled", !!db.prepare("SELECT revoke_tx FROM sell_limits WHERE hash = 'limit1'").get().revoke_tx);

// 10. A mix change while the wallet signs: the reservation under the old mix can't be activated, is cancelled on chain,
// and only then may the new mix be reserved.
const limit2 = limitOf("2");
check("a new reservation under the first mix", reserve("limit2", limit2).grants?.length === 1);
stopSelling(W, "Your mix changed.", mixB); // what saving a rule with a new mix does
check("signed after the mix changed: refused", /stopped or your mix changed/.test(activate("limit2", limit2, mixB) ?? ""));
check("the new mix waits for the old reservation's cancel", /still being cancelled/.test(reserve("limit3", limitOf("3", mixB), mixB).error ?? ""));
await revokedAtSafe();
check("the old reservation is cancelled on chain, though it was never approved", await isRevoked(limit2) && !!db.prepare("SELECT revoke_tx FROM sell_limits WHERE hash = 'limit2'").get().revoke_tx);
const limit3 = limitOf("3", mixB);
check("then the new mix may be reserved", reserve("limit3", limit3, mixB).grants?.length === 1);

// 11. A stop while the wallet signs: the reservation can't be activated and is cancelled. A request that began before
// a stop can't reserve after it.
const before = sellingGen(W);
stopSelling(W, "stopped");
check("signed after a stop: refused", /stopped or your mix changed/.test(activate("limit3", limit3, mixB) ?? ""));
check("a reservation begun before a stop is refused after it", /just stopped/.test(reserve("limit4", limitOf("4", mixB), mixB, before).error ?? ""));
await revokedAtSafe();
check("the stopped reservation is cancelled on chain", await isRevoked(limit3));

// 12. A signed limit Nest never reserved (say the page was tampered with): refused and cancelled on chain.
const stray = limitOf("5", mixB);
check("a signed limit Nest never reserved is refused", /not one Nest asked for/.test(activate("stray", stray, mixB) ?? ""));
await revokedAtSafe();
check("and cancelled on chain", await isRevoked(stray));
check("a stray from a wallet with no live rule is refused without creating work", /not one Nest asked for/.test(activateSellLimit("0x00000000000000000000000000000000000000aa", "stray2", "NVDA", stray, "0x01", null, 1_000) ?? "") && !db.prepare("SELECT 1 FROM sell_limits WHERE hash = 'stray2'").get());
check("no rebalance was planned without a live signed limit", rows().length === 1);

console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
