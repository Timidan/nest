// Runs NestSeller on real Base mainnet state with eth_simulateV1 (Coinbase's B20 stock tokens can't run on a local fork).
// Nothing is sent: no keys, no funds. Against Nest's deployed StockRouter, a real Coinbase smart wallet holding real
// NVDAc, the real permission manager and pool. Usage: (cd contracts && forge build) && node contracts/script/simulate-seller.mjs
import { readFileSync } from "node:fs";
import { concat, createPublicClient, decodeErrorResult, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, formatUnits, getContractAddress, http, parseAbi, toHex } from "viem";
import { base } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount, sign } from "viem/accounts";

const RPC = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";
const ROUTER = "0xac124f448e135DC460ffa08aA8b3C68E7b093c55", OWNER = "0xf2544678Fc5449b5Bd4E69A7419E1aD2d205CEe6", OPERATOR = "0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", SPM = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad", FACTORY = "0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a";
const NVDA = { token: "0xb20000000000000000000078ee7ce2fE4908108C", pool: "0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC" };
const MSFT_POOL = "0x2740C0faAb738F6e346e545fDE02aEF9B1A01ee7";
const key = generatePrivateKey(); // a throwaway owner for the simulated wallet, never funded or kept
const deployer = "0x00000000000000000000000000000000000de901", user = privateKeyToAccount(key).address, stranger = "0x000000000000000000000000000000000000bad1", feedMaker = "0x000000000000000000000000000000000000fee0";
const art = (p) => JSON.parse(readFileSync(new URL(`../out/${p}`, import.meta.url)));
const sellerArt = art("NestSeller.sol/NestSeller.json"), feedArt = art("StockRouter.t.sol/FakeFeed.json"), routerArt = art("StockRouter.sol/StockRouter.json");
const client = createPublicClient({ chain: base, transport: http(RPC) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const factoryAbi = parseAbi(["function createAccount(bytes[] owners, uint256 nonce) returns (address)", "function getAddress(bytes[] owners, uint256 nonce) view returns (address)"]);
const walletAbi = parseAbi(["function execute(address target, uint256 value, bytes data)", "function addOwnerAddress(address owner)", "function replaySafeHash(bytes32 hash) view returns (bytes32)"]);
const spPerm = "(address account,address spender,address token,uint160 allowance,uint48 period,uint48 start,uint48 end,uint256 salt,bytes extraData)";
const spmAbi = parseAbi([`function approve(${spPerm} spendPermission) returns (bool)`, `function getHash(${spPerm} spendPermission) view returns (bytes32)`, "error InvalidSignature()", "error UnauthorizedSpendPermission()", "error ExceededSpendPermission(uint256 value, uint256 allowance)", "error AfterSpendPermissionEnd(uint48 currentTimestamp, uint48 end)", "error BeforeSpendPermissionStart(uint48 currentTimestamp, uint48 start)"]);
const slot0 = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, bool)", "function token0() view returns (address)"]);

const owners = [encodeAbiParameters([{ type: "address" }], [user])];
const wallet = await client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "getAddress", args: [owners, 0n] });
const seller = getContractAddress({ from: deployer, nonce: 0n }), farFeed = getContractAddress({ from: feedMaker, nonce: 0n });
const block = await client.getBlock();
const now = Number(block.timestamp);
const nvdaFeed = await client.readContract({ address: ROUTER, abi: parseAbi(["function feedOf(address) view returns (address)"]), functionName: "feedOf", args: [NVDA.pool] });
const [[sq], t0] = await Promise.all([client.readContract({ address: NVDA.pool, abi: slot0, functionName: "slot0" }), client.readContract({ address: NVDA.pool, abi: slot0, functionName: "token0" })]);
const px = (Number(sq) / 2 ** 96) ** 2, poolAnswer = BigInt(Math.round((t0.toLowerCase() === USDC.toLowerCase() ? 1 / px : px) * 100 * 1e8));

// A sell order: exactly `units` of NVDAc, at least `min` USDC, one day's period, ending in an hour.
const order = (salt, min, over = {}) => ({ account: wallet, spender: seller, token: NVDA.token, allowance: 20_000_000n, period: 86400, start: now - 60, end: now + 3600, salt, extraData: encodeAbiParameters([{ type: "uint256" }], [min]), ...over });
const approve = (label, p) => [label, { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [SPM, 0n, encodeFunctionData({ abi: spmAbi, functionName: "approve", args: [p] })] }) }];
const sell = (p, from = OPERATOR, pool = NVDA.pool, signature = "0x") => ({ from, to: seller, data: encodeFunctionData({ abi: sellerArt.abi, functionName: "sell", args: [p, signature, pool] }) });
const asOwner = (fn, args) => ({ from: OWNER, to: ROUTER, data: encodeFunctionData({ abi: routerArt.abi, functionName: fn, args }) });
const balance = (token, who, label) => [label, { from: deployer, to: token, data: encodeFunctionData({ abi: erc20, functionName: "balanceOf", args: [who] }) }];
const setup = [
  ["deploy NestSeller, reading Nest's deployed router", { from: deployer, data: concat([sellerArt.bytecode.object, encodeAbiParameters([{ type: "address" }], [ROUTER])]) }],
  ["create the user's smart wallet", { from: deployer, to: FACTORY, data: encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [owners, 0n] }) }],
  ["fund it with 1 NVDAc", { from: NVDA.pool, to: NVDA.token, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [wallet, 100_000_000n] }) }],
  ["user adds the permission manager", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [wallet, 0n, encodeFunctionData({ abi: walletAbi, functionName: "addOwnerAddress", args: [SPM] })] }) }],
];
const simulate = async (steps) => (await client.request({ method: "eth_simulateV1", params: [{ blockStateCalls: [{ calls: steps.map(([, c]) => ({ ...c, gas: toHex(15_000_000) })) }], validation: false }, toHex(block.number)] }))[0].calls;
const errorName = (c) => { try { return decodeErrorResult({ abi: [...sellerArt.abi, ...spmAbi], data: c.error?.data ?? c.returnData }).errorName; } catch { return null; } };

// 1. What 0.2 NVDAc sells for right now: an order with no minimum of its own (the Chainlink floor still holds).
const probe = await simulate([...setup, approve("user signs a sell order", order(1n, 0n)), ["carry it out", sell(order(1n, 0n))]]);
if (probe.some((c) => c.status !== "0x1")) { console.log("probe failed:", probe.map((c, i) => `${i + 1}:${c.status}:${errorName(c) ?? ""}`).join(" ")); process.exit(1); }
const proceeds = decodeFunctionResult({ abi: sellerArt.abi, functionName: "sell", data: probe.at(-1).returnData });
const min = (proceeds * 99n) / 100n;
console.log(`0.2 NVDAc sells for ${formatUnits(proceeds, 6)} USDC now; the user's order asks at least ${formatUnits(min, 6)}`);

// The production path: the wallet signs an order (ERC-1271, as a Base Account does) and is never asked to approve it.
const signOrder = async (p) => {
  const hash = await client.readContract({ address: SPM, abi: spmAbi, functionName: "getHash", args: [p] });
  const [, , , , safe] = await simulate([...setup, ["replay-safe hash", { from: deployer, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "replaySafeHash", args: [hash] }) }]]);
  const sig = await sign({ hash: decodeFunctionResult({ abi: walletAbi, functionName: "replaySafeHash", data: safe.returnData }), privateKey: key, to: "hex" });
  return encodeAbiParameters([{ type: "tuple", components: [{ type: "uint256" }, { type: "bytes" }] }], [[0n, sig]]);
};
const viaSig = order(11n, min), forged = order(12n, min), viaSigSignature = await signOrder(viaSig), stolenSignature = await signOrder(order(13n, min));
const main = order(2n, min), greedy = order(3n, proceeds * 2n), twoPeriods = order(4n, min, { period: 1800 }), toRouter = order(5n, min, { spender: ROUTER });
const noMin = order(6n, min, { extraData: "0x" }), unapproved = order(7n, min), expired = order(8n, min, { start: now - 7200, end: now - 60 }), later = order(9n, min), farOff = order(10n, 0n);
const steps = [
  ...setup,
  ["sell floor for 0.2 NVDAc", { from: deployer, to: seller, data: encodeFunctionData({ abi: sellerArt.abi, functionName: "floorOf", args: [NVDA.pool, 20_000_000n] }) }],
  ...[["the order", main], ["an order asking twice the market", greedy], ["an order whose life spans two periods", twoPeriods], ["an order naming the router", toRouter], ["an order with no minimum", noMin], ["an expired order", expired], ["an order for later", later], ["an order with no minimum of its own", farOff]].map(([l, p]) => approve(`user signs ${l}`, p)),
  ["a stranger carries out the user's order", sell(main, stranger)],
  ["the same order again", sell(main)],
  ["the order asking twice the market", sell(greedy)],
  ["the order whose life spans two periods", sell(twoPeriods)],
  ["the order naming the router", sell(toRouter)],
  ["the order with no minimum", sell(noMin)],
  ["an order the wallet never approved", sell(unapproved)],
  ["the expired order", sell(expired)],
  ["the order on another stock's pool", sell(later, OPERATOR, MSFT_POOL)],
  ["router owner pauses", asOwner("setPaused", [true])],
  ["an order while paused", sell(later)],
  ["router owner unpauses", asOwner("setPaused", [false])],
  ["deploy a feed 25% above NVDA's pool price", { from: feedMaker, data: concat([feedArt.bytecode.object, encodeAbiParameters([{ type: "int256" }], [(poolAnswer * 125n) / 100n])]) }],
  ["router owner points NVDA at it", asOwner("setPool", [NVDA.pool, farFeed, true])],
  ["an order with no minimum, under that Chainlink floor", sell(farOff)],
  ["router owner restores NVDA's feed", asOwner("setPool", [NVDA.pool, nvdaFeed, true])],
  ["router owner stops allowing the NVDA pool", asOwner("setPool", [NVDA.pool, nvdaFeed, false])],
  ["an order on a pool the router no longer allows", sell(later)],
  ["router owner allows it again", asOwner("setPool", [NVDA.pool, nvdaFeed, true])],
  ["the order for later, carried out by Nest", sell(later)],
  ["an order the wallet signed and never approved, carried out by Nest with its signature", sell(viaSig, OPERATOR, NVDA.pool, viaSigSignature)],
  ["that signed order again", sell(viaSig, OPERATOR, NVDA.pool, viaSigSignature)],
  ["an order sent with another order's signature", sell(forged, OPERATOR, NVDA.pool, stolenSignature)],
  balance(NVDA.token, wallet, "wallet NVDAc balance"),
  balance(USDC, wallet, "wallet USDC balance"),
  balance(NVDA.token, seller, "seller NVDAc balance"),
  balance(USDC, seller, "seller USDC balance"),
];
const expected = {
  "the same order again": "ExceededSpendPermission", "the order asking twice the market": "Slippage", "the order whose life spans two periods": "BadPermission",
  "the order naming the router": "BadPermission", "the order with no minimum": "BadPermission", "an order the wallet never approved": "UnauthorizedSpendPermission",
  "the expired order": "AfterSpendPermissionEnd", "the order on another stock's pool": "WrongPool", "an order while paused": "IsPaused",
  "an order with no minimum, under that Chainlink floor": "Slippage", "an order on a pool the router no longer allows": "PoolNotAllowed",
  "that signed order again": "ExceededSpendPermission", "an order sent with another order's signature": "InvalidSignature",
};
const calls = await simulate(steps);
let ok = true, sold = [];
calls.forEach((c, i) => {
  const [label] = steps[i], want = expected[label], got = c.status === "0x1" ? null : errorName(c) ?? c.error?.message ?? "reverted";
  const pass = want ? got === want : got === null;
  if (!pass) ok = false;
  let note = "";
  if (label.startsWith("wallet") || label.startsWith("seller")) note = ` = ${decodeFunctionResult({ abi: erc20, functionName: "balanceOf", data: c.returnData })}`;
  if (label === "sell floor for 0.2 NVDAc" && c.status === "0x1") note = ` = ${formatUnits(decodeFunctionResult({ abi: sellerArt.abi, functionName: "floorOf", data: c.returnData }), 6)} USDC`;
  if (c.status === "0x1" && label.includes("carr")) { const out = decodeFunctionResult({ abi: sellerArt.abi, functionName: "sell", data: c.returnData }); sold.push(out); note = ` = ${formatUnits(out, 6)} USDC to the wallet`; }
  console.log(`${pass ? "ok  " : "FAIL"} ${i + 1}. ${label}${want ? ` (refused: ${got})` : got ? ` (refused: ${got})` : ""}${note}`);
});
const bal = (label) => decodeFunctionResult({ abi: erc20, functionName: "balanceOf", data: calls[steps.findIndex(([l]) => l === label)].returnData });
const checks = [
  ["wallet sold exactly 0.6 NVDAc", bal("wallet NVDAc balance") === 40_000_000n],
  ["wallet got every USDC of every sale", bal("wallet USDC balance") === sold.reduce((a, b) => a + b, 0n)],
  ["the seller keeps nothing", bal("seller NVDAc balance") === 0n && bal("seller USDC balance") === 0n],
];
for (const [label, pass] of checks) { if (!pass) ok = false; console.log(`${pass ? "ok  " : "FAIL"} ${label}`); }
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
