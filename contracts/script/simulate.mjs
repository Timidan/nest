// Runs the whole invest flow on real Base mainnet state with eth_simulateV1, inside Base's own node,
// because Coinbase's stock tokens (B20) are native to the node and a local Foundry fork can't execute them.
// Nothing is sent: no keys, no funds.
// Usage: node contracts/script/simulate.mjs          (one 5 USDC buy of NVDAc, and an over-allowance attempt)
//        node contracts/script/simulate.mjs --all    ($1 of every stock in src/lib/pools.ts)
import { readFileSync } from "node:fs";
import {
  createPublicClient, http, encodeFunctionData, encodeAbiParameters, decodeFunctionResult, decodeErrorResult, getContractAddress,
  parseAbi, concat, toHex, stringToHex, formatUnits,
} from "viem";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL ?? "https://base-rpc.publicnode.com";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const NVDAC = "0xb20000000000000000000078ee7ce2fE4908108C";
const POOL = "0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC";
const SPM = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad";
const FACTORY = "0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a";
const deployer = "0x00000000000000000000000000000000d3a1e7e5"; // the operator
const owner = "0x000000000000000000000000000000000000a11c"; // deploys the router and allows pools; never the operator
const ALL = process.argv.includes("--all");
// Every mapped stock pool, read from the generated pools file and the stock list.
const poolSrc = readFileSync(new URL("../../src/lib/pools.ts", import.meta.url), "utf8");
const stockSrc = readFileSync(new URL("../../src/lib/stocks.ts", import.meta.url), "utf8");
const stockOf = Object.fromEntries([...stockSrc.matchAll(/ticker: "(\w+)".*?token: "(0x\w+)".*?(?:navFeed: "(0x\w+)")?\s*},/g)].map(([, t, token, feed]) => [t, { token, feed }]));
// The router only buys stocks it can hold to a Chainlink price floor, so only stocks with a feed are tried.
const targets = ALL
  ? [...poolSrc.matchAll(/(\w+): \{ pool: "(0x\w+)"/g)].map(([, ticker, pool]) => ({ ticker, pool, ...stockOf[ticker] })).filter((t) => t.feed)
  : [{ ticker: "NVDA", pool: POOL, token: NVDAC, feed: stockOf.NVDA.feed }];
const user = "0x0000000000000000000000000000000000005e55";

const artifact = JSON.parse(readFileSync(new URL("../out/StockRouter.sol/StockRouter.json", import.meta.url)));
const fakeFeedArtifact = JSON.parse(readFileSync(new URL("../out/StockRouter.t.sol/FakeFeed.json", import.meta.url)));
const feedMaker = "0x000000000000000000000000000000000000fee0";
const fakeFeed = getContractAddress({ from: feedMaker, nonce: 0n }); // claims NVDA trades 20% below where the pool is
const routerAbi = artifact.abi;
const client = createPublicClient({ chain: base, transport: http(RPC) });

const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const factoryAbi = parseAbi(["function createAccount(bytes[] owners, uint256 nonce) returns (address)", "function getAddress(bytes[] owners, uint256 nonce) view returns (address)"]);
const walletAbi = parseAbi(["function execute(address target, uint256 value, bytes data)", "function addOwnerAddress(address owner)"]);
const spPerm = "(address account,address spender,address token,uint160 allowance,uint48 period,uint48 start,uint48 end,uint256 salt,bytes extraData)";
const spmAbi = parseAbi([`function approve(${spPerm} spendPermission) returns (bool)`, `function revoke(${spPerm} spendPermission) returns (bool)`, "error UnauthorizedSpendPermission()", "error ExceededSpendPermission(uint256 value, uint256 allowance)", "error ZeroValue()"]);

const owners = [encodeAbiParameters([{ type: "address" }], [user])];
const wallet = await client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "getAddress", args: [owners, 0n] });
const router = getContractAddress({ from: owner, nonce: 0n });
const now = BigInt(Math.floor(Date.now() / 1000));
// The user's stock picks are signed into the permission; the router refuses any other stock.
const picks = targets.map((t) => t.token);
const permission = { account: wallet, spender: router, token: USDC, allowance: ALL ? 30_000_000n : 20_000_000n, period: 604800, start: Number(now - 60n), end: Number(now + 2592000n), salt: 0n, extraData: encodeAbiParameters([{ type: "address[]" }, { type: "uint16" }, { type: "uint8[]" }, { type: "bool" }], [picks, 8000, picks.map(() => 5), false]) }; // picks, then the rest of the rule the app signs in
const GOOGL_POOL = "0x16c70F04C3080a127486Cdf5a4C33c066bBF47C3"; // allowlisted, but not one of this user's picks

// ERC-8021 builder code suffix: codes | codes length | schema 0 | marker
const code = process.env.BUILDER_CODE ?? "bc_q71lm5s5"; // Nest's builder code from dashboard.base.org
const suffix = concat([stringToHex(code), toHex(code.length, { size: 1 }), "0x00", "0x80218021802180218021802180218021"]);
const second = { ...permission, salt: 1n }; // a second permission, to turn off from the user's own wallet
const invest = (amount, memo, pool = POOL, perm = permission, minOut = 1n) => concat([
  encodeFunctionData({ abi: routerAbi, functionName: "invest", args: [perm, [{ pool, usdcIn: amount, minOut }], stringToHex(memo, { size: 32 })] }),
  suffix,
]);
const CL_FACTORY = "0x9CB220581b91b0C83223012FE69688b92aD07a76"; // Aerodrome Slipstream pool factory
const constructorArgs = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }], [SPM, USDC, CL_FACTORY, deployer]);

const setup = [
  ["deploy router", { from: owner, data: concat([artifact.bytecode.object, constructorArgs]) }],
  ...targets.map((t) => [`allow the ${t.ticker}c pool`, { from: owner, to: router, data: encodeFunctionData({ abi: routerAbi, functionName: "setPool", args: [t.pool, t.feed, true] }) }]),
  ["create the user's smart wallet", { from: deployer, to: FACTORY, data: encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [owners, 0n] }) }],
  ["fund it with 100 USDC", { from: POOL, to: USDC, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [wallet, 100_000_000n] }) }],
  ["user adds the permission manager", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [wallet, 0n, encodeFunctionData({ abi: walletAbi, functionName: "addOwnerAddress", args: [SPM] })] }) }],
  [`user approves a ${ALL ? 30 : 20} USDC/week permission`, { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [SPM, 0n, encodeFunctionData({ abi: spmAbi, functionName: "approve", args: [permission] })] }) }],
];
const balance = (token, who, label) => [label, { from: deployer, to: token, data: encodeFunctionData({ abi: erc20, functionName: "balanceOf", args: [who] }) }];
const steps = ALL
  ? [
      ...setup,
      ...targets.map((t) => [`price floor for $1 of ${t.ticker}c`, { from: deployer, to: router, data: encodeFunctionData({ abi: routerAbi, functionName: "floorOut", args: [t.pool, 1_000_000n] }) }]),
      ...targets.map((t, i) => [`operator buys $1 of ${t.ticker}c`, { from: deployer, to: router, data: invest(1_000_000n, `all-${i}`, t.pool) }]),
      ...targets.map((t) => balance(t.token, wallet, `wallet ${t.ticker}c balance`)),
      balance(USDC, wallet, "wallet USDC balance"),
      balance(USDC, router, "router USDC balance"),
    ]
  : [
      ...setup,
      ["operator invests 5 USDC into NVDAc (builder code appended)", { from: deployer, to: router, data: invest(5_000_000n, "inv-001") }],
      ["operator sends the same payment's buy a second time", { from: deployer, to: router, data: invest(5_000_000n, "inv-001") }],
      ["operator tries 25 USDC (over the allowance)", { from: deployer, to: router, data: invest(25_000_000n, "too-much") }],
      ["operator sends a buy with nothing in it", { from: deployer, to: router, data: concat([encodeFunctionData({ abi: routerAbi, functionName: "invest", args: [permission, [], stringToHex("empty", { size: 32 })] }), suffix]) }],
      // minOut 0: the operator asks for nothing, so only the router's own floor (rounded up to one unit) can refuse it.
      ["operator buys one millionth of a dollar with no minimum of its own", { from: deployer, to: router, data: invest(1n, "dust", POOL, permission, 0n) }],
      ["owner allows the GOOGLc pool too", { from: owner, to: router, data: encodeFunctionData({ abi: routerAbi, functionName: "setPool", args: [GOOGL_POOL, stockOf.GOOGL.feed, true] }) }],
      ["operator buys GOOGLc, which the user did not pick", { from: deployer, to: router, data: invest(2_000_000n, "not-picked", GOOGL_POOL) }],
      ["deploy a feed 20% below the pool price", { from: feedMaker, data: concat([fakeFeedArtifact.bytecode.object, encodeAbiParameters([{ type: "int256" }], [10_700_000_000n])]) }],
      ["owner points the NVDAc pool at that feed", { from: owner, to: router, data: encodeFunctionData({ abi: routerAbi, functionName: "setPool", args: [POOL, fakeFeed, true] }) }],
      ["operator buys with minOut 1, pool far above the feed", { from: deployer, to: router, data: invest(5_000_000n, "far-off") }],
      ["operator relays the user's turn-off through the router", { from: deployer, to: router, data: encodeFunctionData({ abi: routerAbi, functionName: "revoke", args: [permission] }) }],
      ["operator tries after the relayed turn-off", { from: deployer, to: router, data: invest(1_000_000n, "after-relay") }],
      ["user approves a second permission", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [SPM, 0n, encodeFunctionData({ abi: spmAbi, functionName: "approve", args: [second] })] }) }],
      ["user revokes it from their own wallet, without Nest", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [SPM, 0n, encodeFunctionData({ abi: spmAbi, functionName: "revoke", args: [second] })] }) }],
      ["operator tries after the wallet turn-off", { from: deployer, to: router, data: invest(1_000_000n, "after-wallet", POOL, second) }],
      balance(NVDAC, wallet, "wallet NVDAc balance"),
      balance(USDC, wallet, "wallet USDC balance"),
      balance(NVDAC, router, "router NVDAc balance"),
    ];

const [block] = await client.request({
  method: "eth_simulateV1",
  params: [{ blockStateCalls: [{ calls: steps.map(([, c]) => ({ ...c, gas: toHex(15_000_000) })) }], validation: false, traceTransfers: true }, "latest"],
});

const MEMO_TOPIC_WANTED = stringToHex("inv-001", { size: 32 }).slice(2);
let ok = true;
block.calls.forEach((c, i) => {
  const [name] = steps[i];
  const status = c.status === "0x1" ? "ok" : "reverted";
  let note = "";
  if (name.endsWith("balance")) {
    const v = decodeFunctionResult({ abi: erc20, functionName: "balanceOf", data: c.returnData });
    note = name.includes("USDC") ? `${formatUnits(v, 6)} USDC` : `${formatUnits(v, 8)} ${name.split(" ")[1]} (raw ${v})`;
    // What must be true at the end: the wallet holds every stock it bought and exactly the USDC it did not spend, and the router holds nothing.
    const spent = ALL ? BigInt(targets.length) * 1_000_000n : 5_000_000n;
    const right = name.startsWith("router") ? v === 0n : name.includes("USDC") ? v === 100_000_000n - spent : v > 0n;
    if (!right) { ok = false; note += "  <- WRONG"; }
  }
  if (name.startsWith("operator buys")) note = `gas ${BigInt(c.gasUsed)}`;
  if (name.startsWith("price floor") && c.status === "0x1") note = `at least ${formatUnits(decodeFunctionResult({ abi: routerAbi, functionName: "floorOut", data: c.returnData }), 8)}`;
  if (name.startsWith("operator invests")) {
    const memoSeen = c.logs.some((l) => l.data.includes(MEMO_TOPIC_WANTED) || l.topics.some((t) => t.includes(MEMO_TOPIC_WANTED)));
    note = `${c.logs.length} logs, memo in logs: ${memoSeen}, gas ${BigInt(c.gasUsed)}`;
    if (!memoSeen) ok = false;
  }
  console.log(`${String(i + 1).padStart(2)}. ${status.padEnd(8)} ${name}${note ? " - " + note : ""}`);
  // Each refusal must be the right one: the router's own error where it is the router refusing.
  // Each refusal must be the exact one: Coinbase's own error where the permission manager refuses, the router's where it does.
  const expected = name.includes("over the allowance") ? "ExceededSpendPermission" : name.includes("nothing in it") ? "ZeroValue" : name.includes("one millionth") ? "Slippage" : name.includes("a second time") ? "AlreadyInvested" : name.includes("turn-off") && name.includes("tries") ? "UnauthorizedSpendPermission" : name.includes("far above the feed") ? "Slippage" : name.includes("did not pick") ? "NotPicked" : null;
  if (status === "reverted" && expected) {
    let why = "an error neither the router nor the permission manager names";
    const data = c.error?.data ?? c.returnData;
    if (process.env.DEBUG) console.log("    raw:", JSON.stringify({ returnData: c.returnData, error: c.error }).slice(0, 300));
    try { why = decodeErrorResult({ abi: [...routerAbi, ...spmAbi], data }).errorName; } catch {}
    console.log(`    refused: ${why}`);
    if (why !== expected) ok = false;
  }
  if ((status === "reverted") !== !!expected) ok = false;
  if (status === "reverted" && !expected) console.log("    revert data:", c.returnData, c.error?.message ?? "");
});
console.log(ok ? "\nPASS: the flow behaves as intended on Base mainnet state" : "\nFAIL");
process.exit(ok ? 0 : 1);
