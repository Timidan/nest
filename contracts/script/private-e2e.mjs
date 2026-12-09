// End to end on a local chain: a client pays a private box, and the real payout worker (src/lib/payout.ts, a fresh
// process per tick) sweeps it into the pool, proves each note and pays it to the freelancer's wallet. USDC is a test
// token placed at Base's USDC address, so the worker runs unchanged.
// Run: anvil --port 8598 --chain-id 8453 --silent &
//      (cd contracts && forge build) && BASE_RPC_URL=http://127.0.0.1:8598 node contracts/script/private-e2e.mjs
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(RPC)) { console.error("Point BASE_RPC_URL at a local anvil chain. This script sends transactions."); process.exit(1); }
const root = new URL("../..", import.meta.url).pathname;
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const DEPLOYER = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // anvil's first test key
const PAYER = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"; // anvil's third, the worker's gas key
const WALLET = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d").address; // the freelancer
const client = createPublicClient({ chain: base, transport: http(RPC) });
const rpc = (method, params) => client.request({ method, params });
const usdc = parseAbi(["function mint(address,uint256)", "function balanceOf(address) view returns (uint256)"]);
const check = (ok, what) => { if (!ok) throw new Error(`FAILED: ${what}`); console.log(`ok   ${what}`); };

// 1. A test USDC at Base's address, then the pool, deployed by the real deploy script.
await rpc("anvil_setCode", [USDC, JSON.parse(readFileSync(`${root}contracts/out/PrivatePool.t.sol/TestUSDC.json`, "utf8")).deployedBytecode.object]);
const dep = spawnSync("forge", ["script", "script/DeployPool.s.sol", "--rpc-url", RPC, "--private-key", DEPLOYER, "--broadcast"], { cwd: `${root}contracts`, env: { ...process.env, CEILING: "500" }, encoding: "utf8" });
if (dep.status !== 0) { console.log(dep.stdout, dep.stderr); throw new Error("deploy failed"); }
const pool = dep.stdout.match(/pool (0x[0-9a-fA-F]{40})/)[1];
const fromBlock = dep.stdout.match(/block (\d+)/)[1];
console.log("pool", pool);
const deployCheck = spawnSync("node", ["contracts/script/check-pool.mjs"], { cwd: root, env: { ...process.env, BASE_RPC_URL: RPC, POOL: pool, CEILING: "500", PAUSER: privateKeyToAccount(DEPLOYER).address }, encoding: "utf8" });
check(deployCheck.status === 0, "the deployed pool, verifier and libraries match the reviewed build (check-pool.mjs)");
const wrong = spawnSync("node", ["contracts/script/check-pool.mjs"], { cwd: root, env: { ...process.env, BASE_RPC_URL: RPC, POOL: pool, CEILING: "600", PAUSER: privateKeyToAccount(DEPLOYER).address }, encoding: "utf8" });
check(wrong.status !== 0 && /FAILED\s+its ceiling/.test(wrong.stdout), "the check refuses a pool whose ceiling is not the intended one");

// 2. The freelancer's browser makes a box: salt, boxHash, address, and the sealed payload (here asking for prompt payout).
const { poseidon2 } = await import(`${root}src/lib/poseidon2.ts`);
const { boxAddress, newSalt, seal } = await import(`${root}src/lib/privatepay.ts`);
const codeHash = await client.readContract({ address: pool, abi: parseAbi(["function boxCodeHash() view returns (bytes32)"]), functionName: "boxCodeHash" });
const salt = newSalt(), boxHash = poseidon2(BigInt(WALLET), salt), box = boxAddress(pool, boxHash, codeHash);
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pub = publicKey.export({ format: "der", type: "spki" }).toString("base64"); // NEXT_PUBLIC_BOX_KEY
const payload = await seal(pub, WALLET, salt, true); // the browser's own sealing code
const dbFile = `${root}data/private-e2e.db`;
rmSync(dbFile, { force: true }); rmSync(`${dbFile}-wal`, { force: true }); rmSync(`${dbFile}-shm`, { force: true });
process.env.DATABASE_FILE = dbFile;
const { getDb } = await import(`${root}src/lib/db.ts`);
const addBox = (b, h, p) => getDb().prepare("INSERT INTO boxes (box, box_hash, payload, created_at) VALUES (?, ?, ?, ?)").run(b.toLowerCase(), toHex(h), p, Date.now());
addBox(box, boxHash, payload);
// The wallet is a Nest account with a live rule (the signed statement): only then is its box served and swept.
getDb().prepare("INSERT INTO accounts (address, team, created_at) VALUES (?, 1, ?)").run(WALLET.toLowerCase(), Date.now());
getDb().prepare("INSERT INTO permissions (hash, account, permission, signature, created_at, created_block, watched) VALUES ('perm1', ?, '{\"end\":281474976710655}', '0x01', ?, 0, 1)").run(WALLET.toLowerCase(), Date.now());
// A wallet whose only permission has run out: its box must not be served either.
const expired_w = privateKeyToAccount("0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba").address;
getDb().prepare("INSERT INTO accounts (address, team, created_at) VALUES (?, 1, ?)").run(expired_w.toLowerCase(), Date.now());
getDb().prepare("INSERT INTO permissions (hash, account, permission, signature, created_at, created_block, watched) VALUES ('perm-old', ?, '{\"end\":1700000000}', '0x01', ?, 0, 1)").run(expired_w.toLowerCase(), Date.now());
// A box for a wallet that never signed up: it must get no pay page and its money must not be swept.
const stranger_w = privateKeyToAccount("0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a").address;
const saltX = newSalt(), boxHashX = poseidon2(BigInt(stranger_w), saltX), boxX = boxAddress(pool, boxHashX, codeHash);
addBox(boxX, boxHashX, await seal(pub, stranger_w, saltX, true));
const saltE = newSalt(), boxHashE = poseidon2(BigInt(expired_w), saltE), boxE = boxAddress(pool, boxHashE, codeHash);
addBox(boxE, boxHashE, await seal(pub, expired_w, saltE, true));

// 3. The client pays the box: $37.52 (notes 20, 10, 5; $2.52 waits in the box for the next payment).
const deployer = createWalletClient({ account: privateKeyToAccount(DEPLOYER), chain: base, transport: http(RPC) });
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: USDC, abi: usdc, functionName: "mint", args: [box, 37_520_000n] }) });
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: USDC, abi: usdc, functionName: "mint", args: [boxX, 10_000_000n] }) });
await rpc("anvil_setBalance", [privateKeyToAccount(PAYER).address, toHex(parseEther("1"))]);
await rpc("anvil_mine", ["0x28"]);

// 4. The worker runs tick by tick, as its own process, until the wallet has its money.
const env = { ...process.env, BASE_RPC_URL: RPC, NEXT_PUBLIC_PRIVATE_POOL: pool, POOL_FROM_BLOCK: fromBlock, PAYOUT_KEY: PAYER, DATABASE_FILE: dbFile,
  BOX_PRIVATE_KEY: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64") };
const balance = (a) => client.readContract({ address: USDC, abi: usdc, functionName: "balanceOf", args: [a] });
let workerLog = "";
for (let i = 0; i < 12 && (await balance(WALLET)) < 35_000_000n; i++) {
  const r = spawnSync("node", ["src/lib/payout.ts", "--once"], { cwd: root, env, encoding: "utf8" });
  workerLog += r.stdout + r.stderr;
  process.stdout.write(r.stdout.split("\n").filter((l) => /sweep|note|failed|set aside|opened/.test(l)).map((l) => `     worker: ${l.slice(25)}\n`).join(""));
  if (r.status !== 0) { console.log(r.stdout, r.stderr); throw new Error("the worker stopped with an error"); }
  await rpc("anvil_mine", ["0x28"]); // what it sent becomes part of the chain's safe block
}
check((await balance(WALLET)) === 35_000_000n, "the wallet received $35.00 from the pool");
check((await balance(box)) === 2_520_000n, "the $2.52 under $5 waits in the box");
check((await balance(pool)) === 0n, "the pool holds nothing once every note is paid");
const paid = getDb().prepare("SELECT COUNT(*) AS n FROM leaves WHERE paid_tx IS NOT NULL").get().n;
check(paid === 3, "three notes recorded as paid");
const again = spawnSync("node", ["src/lib/payout.ts", "--once"], { cwd: root, env, encoding: "utf8" });
check(again.status === 0 && !/pay a|sweep a box/.test(again.stdout), "another tick sends nothing (the $2.52 leftover is not split into small notes)");
// A new small payment to the same link still goes through: only the fresh $0.75 becomes notes ($0.50, $0.20, $0.05).
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: USDC, abi: usdc, functionName: "mint", args: [box, 750_000n] }) });
await rpc("anvil_mine", ["0x28"]);
for (let i = 0; i < 10 && (await balance(WALLET)) < 35_750_000n; i++) {
  const r = spawnSync("node", ["src/lib/payout.ts", "--once"], { cwd: root, env, encoding: "utf8" });
  workerLog += r.stdout + r.stderr;
  if (r.status !== 0) { console.log(r.stdout, r.stderr); throw new Error("the worker stopped with an error"); }
  await rpc("anvil_mine", ["0x28"]);
}
const settled = spawnSync("node", ["src/lib/payout.ts", "--once"], { cwd: root, env, encoding: "utf8" }); // also marks the last payout final
workerLog += settled.stdout + settled.stderr;
check((await balance(WALLET)) === 35_750_000n && (await balance(box)) === 2_520_000n && !/pay a|sweep a box/.test(settled.stdout), "a later $0.75 to the link is paid out in full; the $2.52 still waits");
const okOf = (b) => getDb().prepare("SELECT ok FROM boxes WHERE box = ?").get(b.toLowerCase()).ok;
check(okOf(box) > Date.now() - 600_000 && okOf(boxX) === 0 && okOf(boxE) === 0 && (await balance(boxX)) === 10_000_000n, "a box is served only while its wallet has a live, unexpired rule (none, or an expired one: no pay page, not swept)");
const rows = getDb().prepare("SELECT paid_tx FROM leaves WHERE paid_tx IS NOT NULL").all();
check(rows.every((r) => r.paid_tx === "sent" || r.paid_tx === "spent"), "the database keeps only a paid marker, never the payout transaction (which names the wallet)");
workerLog += again.stdout + again.stderr;
check(!workerLog.toLowerCase().includes(WALLET.toLowerCase().slice(2)), "the worker's log never prints the wallet");

// 5. Recovery with Nest offline: a second link, paid $15, that the worker never touches. Only the saved recovery file,
// the chain and the circuit files are used, and a stranger's key pays the gas.
const { writeFileSync } = await import("node:fs");
const salt2 = newSalt(), boxHash2 = poseidon2(BigInt(WALLET), salt2), box2 = boxAddress(pool, boxHash2, codeHash);
const recovery = `${root}data/private-e2e-recovery.json`;
writeFileSync(recovery, JSON.stringify({ what: "Nest private pay link", chain: 8453, pool, wallet: WALLET, salt: salt2.toString(), boxHash: toHex(boxHash2), box: box2 }));
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: USDC, abi: usdc, functionName: "mint", args: [box2, 15_000_000n] }) });
const before = await balance(WALLET);
const stranger = "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"; // anvil's fourth test key
await rpc("anvil_setBalance", [privateKeyToAccount(stranger).address, toHex(parseEther("1"))]);
const rec = spawnSync("node", ["src/lib/recover.ts", recovery], { cwd: root, env: { ...process.env, BASE_RPC_URL: RPC, RECOVER_KEY: stranger, POOL_FROM_BLOCK: fromBlock }, encoding: "utf8" });
process.stdout.write(rec.stdout.split("\n").filter(Boolean).map((l) => `     recover: ${l}\n`).join(""));
if (rec.status !== 0) { console.log(rec.stderr); throw new Error("recovery stopped with an error"); }
check((await balance(WALLET)) - before === 15_000_000n, "recovery with Nest offline paid the second link's $15 to the wallet");
const again2 = spawnSync("node", ["src/lib/recover.ts", recovery], { cwd: root, env: { ...process.env, BASE_RPC_URL: RPC, RECOVER_KEY: stranger, POOL_FROM_BLOCK: fromBlock }, encoding: "utf8" });
check(again2.status === 0 && /2 notes for this link, 0 paid now/.test(again2.stdout) && !/paid to/.test(again2.stdout), "running recovery again pays nothing twice");
const finals = getDb().prepare("SELECT COUNT(*) AS n FROM leaves WHERE final = 1").get().n;
check(finals === 6, "the worker's six payouts are final once Base's safe block shows them spent");

// 6. Recovery while the pool will not take new money: $15 already in the pool as notes, $10 more still in the box, and
// sweeps paused. Recovery must pay the notes it can and leave the rest waiting, not stop.
const salt3 = newSalt(), boxHash3 = poseidon2(BigInt(WALLET), salt3), box3 = boxAddress(pool, boxHash3, codeHash);
writeFileSync(recovery, JSON.stringify({ what: "Nest private pay link", chain: 8453, pool, wallet: WALLET, salt: salt3.toString(), boxHash: toHex(boxHash3), box: box3 }));
const poolAbi3 = parseAbi(["function sweep(uint256) returns (uint256)", "function setSweepsPaused(bool)"]);
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: USDC, abi: usdc, functionName: "mint", args: [box3, 15_000_000n] }) });
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: pool, abi: poolAbi3, functionName: "sweep", args: [boxHash3] }) });
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: USDC, abi: usdc, functionName: "mint", args: [box3, 10_000_000n] }) });
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: pool, abi: poolAbi3, functionName: "setSweepsPaused", args: [true] }) });
const before3 = await balance(WALLET);
const recEnv = { ...process.env, BASE_RPC_URL: RPC, RECOVER_KEY: stranger, POOL_FROM_BLOCK: fromBlock };
const paused = spawnSync("node", ["src/lib/recover.ts", recovery], { cwd: root, env: recEnv, encoding: "utf8" });
process.stdout.write(paused.stdout.split("\n").filter(Boolean).map((l) => `     recover: ${l}\n`).join(""));
check(paused.status === 0 && (await balance(WALLET)) - before3 === 15_000_000n && (await balance(box3)) === 10_000_000n, "with sweeps paused, recovery paid the $15 of notes and left $10 waiting in the box");
await client.waitForTransactionReceipt({ hash: await deployer.writeContract({ address: pool, abi: poolAbi3, functionName: "setSweepsPaused", args: [false] }) });
const resumed = spawnSync("node", ["src/lib/recover.ts", recovery], { cwd: root, env: recEnv, encoding: "utf8" });
process.stdout.write(resumed.stdout.split("\n").filter(Boolean).map((l) => `     recover: ${l}\n`).join(""));
check(resumed.status === 0 && (await balance(WALLET)) - before3 === 25_000_000n && (await balance(box3)) === 0n && /Done: every note/.test(resumed.stdout), "once sweeps resume, running recovery again moves the last $10 and says it is done");
rmSync(recovery, { force: true });
console.log("PASS");
process.exit(0);
