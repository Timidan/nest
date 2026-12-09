// End to end on a local chain, private payment to stock buy: a client pays a private box, the real payout worker moves
// it through the real PrivatePool to the freelancer's Nest wallet, and the real operator records that payout, waits for
// Base's safe block, plans it under the rule (the split applied once) and invests it through the router.
// Coinbase's stock tokens cannot run on a local chain, so the router, the permission manager, Multicall3 and the NVDA
// token and pool are stand-ins (contracts/test/OperatorChain.sol); USDC is a test token at Base's USDC address. The
// pool, its verifier, the worker and the operator are the real ones, each tick a fresh process on one shared database.
// Run: anvil --port 8597 --chain-id 8453 --silent &
//      (cd contracts && forge build) && BASE_RPC_URL=http://127.0.0.1:8597 node contracts/script/private-invest-e2e.mjs
import { spawnSync } from "node:child_process";
import { constants, generateKeyPairSync, publicEncrypt } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWalletClient, http, parseAbi, parseEther, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(RPC)) { console.error("Point BASE_RPC_URL at a local anvil chain. This script sends transactions."); process.exit(1); }
const root = new URL("../..", import.meta.url).pathname;
process.env.DATABASE_FILE = join(mkdtempSync(join(tmpdir(), "nest-private-invest-")), "nest.db");
const { publicClient: client, USDC, SPM, routerAbi, ruleData, memoFor } = await import(`${root}src/lib/chain.ts`);
const { getDb } = await import(`${root}src/lib/db.ts`);
const { POOLS } = await import(`${root}src/lib/pools.ts`);
const { STOCKS } = await import(`${root}src/lib/stocks.ts`);
const { boxAddress, boxHashOf, newSalt } = await import(`${root}src/lib/privatepay.ts`);
const art = (file, name) => JSON.parse(readFileSync(`${root}contracts/out/${file}/${name}.json`, "utf8"));
const rpc = (method, params = []) => client.request({ method, params });
let ok = true;
const check = (name, pass, note = "") => { console.log(`${pass ? "ok      " : "FAILED  "} ${name}${note ? " - " + note : ""}`); ok &&= !!pass; };

const DEPLOYER = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // anvil's first test key
const PAYER = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"; // the payout worker's gas key
const OPERATOR = generatePrivateKey();
const W = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d").address.toLowerCase(); // the freelancer's Nest wallet
const deployer = createWalletClient({ account: privateKeyToAccount(DEPLOYER), chain: base, transport: http(RPC) });
const NVDA = STOCKS.find((s) => s.ticker === "NVDA").token;

// 1. The local chain: test USDC, stand-ins, the stand-in router, and the real pool from the real deploy script.
for (const [addr, file, name] of [[USDC, "PrivatePool.t.sol", "TestUSDC"], [SPM, "OperatorChain.sol", "FakeManager"], ["0xcA11bde05977b3631167028862bE2a173976CA11", "OperatorChain.sol", "FakeMulticall3"], [NVDA, "OperatorChain.sol", "FakeStockAndPool"], [POOLS.NVDA.pool, "OperatorChain.sol", "FakeStockAndPool"]])
  await rpc("anvil_setCode", [addr, art(file, name).deployedBytecode.object]);
for (const k of [OPERATOR, PAYER]) await rpc("anvil_setBalance", [privateKeyToAccount(k).address, toHex(parseEther("1"))]);
const router = (await client.waitForTransactionReceipt({ hash: await deployer.deployContract({ abi: art("OperatorChain.sol", "FakeRouter").abi, bytecode: art("OperatorChain.sol", "FakeRouter").bytecode.object, args: [SPM] }) })).contractAddress;
const dep = spawnSync("forge", ["script", "script/DeployPool.s.sol", "--rpc-url", RPC, "--private-key", DEPLOYER, "--broadcast"], { cwd: `${root}contracts`, env: { ...process.env, CEILING: "500" }, encoding: "utf8" });
if (dep.status !== 0) { console.log(dep.stdout, dep.stderr); throw new Error("deploy failed"); }
const pool = dep.stdout.match(/pool (0x[0-9a-fA-F]{40})/)[1].toLowerCase(), fromBlock = dep.stdout.match(/block (\d+)/)[1];
await rpc("anvil_mine", ["0x28"]);

// 2. The freelancer's account: rule keep 80%, NVDA, $20 a week, and a signed permission (the stand-in manager accepts it).
const db = getDb(), now = Date.now();
db.prepare("INSERT INTO accounts (address, team, created_at) VALUES (?, 1, ?)").run(W, now);
db.prepare("INSERT INTO rules (account, keep_bps, stocks, weekly_cap, updated_at) VALUES (?, 8000, '[\"NVDA\"]', 20000000, ?)").run(W, now);
const permission = { account: W, spender: router, token: USDC, allowance: "20000000", period: 604800, start: 0, end: 281474976710655, salt: "1", extraData: ruleData([NVDA], 8000, [5]) };
db.prepare("INSERT INTO permissions (hash, account, permission, signature, created_at, created_block, watched) VALUES ('perm1', ?, ?, '0x01', ?, 0, 1)").run(W, JSON.stringify(permission), now);

// 3. A private link for that wallet, payout the same day (so the run does not wait days), as the browser makes it.
const salt = newSalt(), boxHash = boxHashOf(W, salt);
const codeHash = await client.readContract({ address: pool, abi: parseAbi(["function boxCodeHash() view returns (bytes32)"]), functionName: "boxCodeHash" });
const box = boxAddress(pool, boxHash, codeHash);
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const sealed = publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(JSON.stringify({ w: W, s: salt.toString(), p: 1 }))).toString("base64");
db.prepare("INSERT INTO boxes (box, box_hash, payload, created_at) VALUES (?, ?, ?, ?)").run(box.toLowerCase(), toHex(boxHash), sealed, now);

const env = { ...process.env, BASE_RPC_URL: RPC, NEXT_PUBLIC_ROUTER: router, NEXT_PUBLIC_PRIVATE_POOL: pool, NEXT_PUBLIC_BUILDER_CODE: "bc_test", POOL_FROM_BLOCK: fromBlock,
  OPERATOR_KEY: OPERATOR, PAYOUT_KEY: PAYER, BOX_PRIVATE_KEY: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64") };
const run = (script) => { const r = spawnSync("node", [script, "--once"], { cwd: root, env, encoding: "utf8" }); if (r.status !== 0) { console.log(r.stdout, r.stderr); throw new Error(`${script} stopped with an error`); } return r.stdout + r.stderr; };
const operator = () => run("src/lib/operator.ts"), worker = () => run("src/lib/payout.ts");
const deposits = () => db.prepare("SELECT tx_hash, log_index, from_address, amount, block_number FROM deposits WHERE account = ? ORDER BY block_number").all(W);
const investments = () => db.prepare("SELECT memo, deposit_tx, usdc_in, legs, status FROM investments WHERE account = ? ORDER BY created_at").all(W);

operator(); // the operator starts watching before any money moves (its scan begins where it first looked)

// 4. The client pays $30 to the box: notes $20 and $10.
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: USDC, abi: parseAbi(["function mint(address,uint256)"]), functionName: "mint", args: [box, 30_000_000n] }) });
await rpc("anvil_mine", ["0x28"]);
worker(); // sweep
await rpc("anvil_mine", ["0x28"]);
worker(); // pays one of the two notes ($20 or $10, picked at random) to the wallet
await rpc("anvil_mine", ["0x4"]); // past the operator's scan margin, not yet in the safe block

// 5. The operator records the payout but does not plan it until Base's safe block holds it.
const early = operator();
let d = deposits();
check("the operator recorded the pool payout as a payment to the wallet", d.length === 1 && d[0].from_address === pool && [20_000_000, 10_000_000].includes(d[0].amount), JSON.stringify(d.map((x) => [x.from_address.slice(0, 8), x.amount])));
const safeBlock = Number((await client.getBlock({ blockTag: "safe" })).number);
check("it does not plan a pool payout before the safe block holds it (and nothing errored)", investments().length === 0 && d[0].block_number > safeBlock && !/plan |failed|error/i.test(early), `payout block ${d[0].block_number}, safe ${safeBlock}`);
await rpc("anvil_mine", ["0x28"]);

// 6. Then it plans that payout under the rule (80% kept, so a fifth is invested: the split once) and buys through the router.
for (let i = 0; i < 6 && investments()[0]?.status !== "confirmed"; i++) { operator(); await rpc("anvil_mine", ["0x28"]); }
let inv = investments();
check("the payout was planned as a buy of NVDA for a fifth of it (keep 80%, applied once)", inv.length === 1 && inv[0].usdc_in === d[0].amount / 5 && JSON.parse(inv[0].legs)[0]?.ticker === "NVDA", JSON.stringify(inv.map((x) => [x.usdc_in, x.status])));
check("the buy is confirmed", inv[0]?.status === "confirmed");
check("its memo is the payout's own (pool transaction and transfer position), never the box or the note", inv[0]?.memo === memoFor(d[0].tx_hash, d[0].log_index));
check("the router recorded it as invested", await client.readContract({ address: router, abi: routerAbi, functionName: "invested", args: [inv[0].memo] }));

// 7. The other note becomes its own payment and its own buy; nothing is bought twice.
worker();
await rpc("anvil_mine", ["0x28"]);
for (let i = 0; i < 6 && investments()[1]?.status !== "confirmed"; i++) { operator(); await rpc("anvil_mine", ["0x28"]); }
inv = investments(); d = deposits();
check("the other note was a second payment, bought for a fifth of it", d.length === 2 && inv.length === 2 && inv[0].usdc_in + inv[1].usdc_in === 6_000_000 && inv[1].status === "confirmed", JSON.stringify(inv.map((x) => [x.usdc_in, x.status])));
operator(); worker(); await rpc("anvil_mine", ["0x28"]); operator();
check("more ticks of both add nothing", investments().length === 2 && deposits().length === 2);

console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
