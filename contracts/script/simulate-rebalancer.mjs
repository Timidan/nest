// Runs NestRebalancer on real Base mainnet state with eth_simulateV1, inside Base's own node, because Coinbase's stock
// tokens (B20) are native to the node and a local Foundry fork can't execute them. Nothing is sent: no keys, no funds.
// Against Nest's deployed StockRouter (its real owner and operator addresses, used only inside the simulation), a real
// Coinbase smart wallet holding real NVDAc, the real permission manager and pools. If a Chainlink feed is more than
// 6 hours old (markets closed), a stand-in feed at the live pool price takes its place, so the run doesn't depend on
// market hours; the stale case itself is checked with the real feed when it is stale.
// Usage: (cd contracts && forge build) && node contracts/script/simulate-rebalancer.mjs
// VIA_SEAT=1: NestAgents is deployed and made the router's operator first, and every operator call goes through it.
import { readFileSync } from "node:fs";
import { concat, createPublicClient, decodeErrorResult, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, formatUnits, getContractAddress, http, parseAbi, stringToHex, toHex } from "viem";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";
const ROUTER = "0xac124f448e135DC460ffa08aA8b3C68E7b093c55", OWNER = "0xf2544678Fc5449b5Bd4E69A7419E1aD2d205CEe6", OPERATOR = "0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", SPM = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad", FACTORY = "0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a";
const NVDA = { token: "0xb20000000000000000000078ee7ce2fE4908108C", pool: "0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC", feed: "0x04689a41629776563E6822F76f2e57D148d28513" };
const MSFT = { token: "0xB200000000000000000000Ab99cFa739E253872B", pool: "0x2740C0faAb738F6e346e545fDE02aEF9B1A01ee7", feed: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c" };
const ANT = { pool: "0x599C4225FE90214795a0be228D20d7680f8CED15" }, GOOGL_POOL = "0x16c70F04C3080a127486Cdf5a4C33c066bBF47C3";
const deployer = "0x00000000000000000000000000000000000de901", user = "0x0000000000000000000000000000000000005e55", stranger = "0x000000000000000000000000000000000000bad1", feedMaker = "0x000000000000000000000000000000000000fee0";
const art = (p) => JSON.parse(readFileSync(new URL(`../out/${p}`, import.meta.url)));
const rebArt = art("NestRebalancer.sol/NestRebalancer.json"), feedArt = art("StockRouter.t.sol/FakeFeed.json"), routerArt = art("StockRouter.sol/StockRouter.json");
const client = createPublicClient({ chain: base, transport: http(RPC) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const factoryAbi = parseAbi(["function createAccount(bytes[] owners, uint256 nonce) returns (address)", "function getAddress(bytes[] owners, uint256 nonce) view returns (address)"]);
const walletAbi = parseAbi(["function execute(address target, uint256 value, bytes data)", "function addOwnerAddress(address owner)"]);
const spPerm = "(address account,address spender,address token,uint160 allowance,uint48 period,uint48 start,uint48 end,uint256 salt,bytes extraData)";
const spmAbi = parseAbi([`function approve(${spPerm} spendPermission) returns (bool)`, "error UnauthorizedSpendPermission()", "error ExceededSpendPermission(uint256 value, uint256 allowance)", "error ZeroValue()"]);
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256 updatedAt, uint80)"]);
const slot0 = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, bool)", "function token0() view returns (address)"]);

const owners = [encodeAbiParameters([{ type: "address" }], [user])];
const wallet = await client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "getAddress", args: [owners, 0n] });
const reb = getContractAddress({ from: deployer, nonce: 0n });
const VIA_SEAT = !!process.env.VIA_SEAT, seatMaker = "0x00000000000000000000000000000000005ea7e0", seat = getContractAddress({ from: seatMaker, nonce: 0n });
const seatArt = JSON.parse(readFileSync(new URL("../out/NestAgents.sol/NestAgents.json", import.meta.url)));
const block = await client.getBlock();
const now = block.timestamp;
ANT.feed = await client.readContract({ address: ROUTER, abi: parseAbi(["function feedOf(address) view returns (address)"]), functionName: "feedOf", args: [ANT.pool] });
// A stock's pool price as a Chainlink-style answer (8 decimals), and whether its real feed is fresh.
const poolAnswer = async (s) => {
  const [[sq], t0] = await Promise.all([client.readContract({ address: s.pool, abi: slot0, functionName: "slot0" }), client.readContract({ address: s.pool, abi: slot0, functionName: "token0" })]);
  const p = (Number(sq) / 2 ** 96) ** 2; // token1 per token0, raw units; USDC has 6 decimals and stock 8
  return BigInt(Math.round((t0.toLowerCase() === USDC.toLowerCase() ? 1 / p : p) * 100 * 1e8));
};
const fresh = async (s) => now - (await client.readContract({ address: s.feed, abi: feedAbi, functionName: "latestRoundData" }))[3] <= 6n * 3600n;
// Every member of the mix needs a fresh price. A member whose real feed is stale now gets a stand-in at its pool price,
// in this order; the far-off feed and the seven-hour section's feeds are deployed after them.
const fakeAt = (n) => getContractAddress({ from: feedMaker, nonce: BigInt(n) });
let standIns = 0;
for (const m of [NVDA, ANT, MSFT]) { [m.fresh, m.answer] = await Promise.all([fresh(m), poolAnswer(m)]); m.priced = m.fresh ? m.feed : fakeAt(standIns++); }
const nvdaFresh = NVDA.fresh, msftFresh = MSFT.fresh, nvdaAnswer = NVDA.answer;
const feeds = { NVDA: NVDA.priced, MSFT: MSFT.priced, far: fakeAt(standIns) };

// The user lets Nest sell up to half an NVDAc a week, only within their mix: NVDA, ANT and MSFT at equal weights.
const mixOf = (weights, pools = [NVDA.pool, ANT.pool, MSFT.pool]) => encodeAbiParameters([{ type: "address[]" }, { type: "uint16[]" }], [pools, weights]);
const permission = { account: wallet, spender: reb, token: NVDA.token, allowance: 50_000_000n, period: 604800, start: Number(now - 60n), end: Number(now + 2592000n), salt: 7n, extraData: mixOf([1, 1, 1]) };
const toRouter = { ...permission, spender: ROUTER };
const daily = { ...permission, period: 86400, salt: 9n }; // a grant that refreshes daily: refused, whatever it says
// A second grant whose mix is mostly NVDA (10:1:1): selling much of the NVDA would move the wallet away from it.
const heavy = { ...permission, salt: 8n, extraData: mixOf([10, 1, 1]) };
// Unsigned grants: the contract refuses these before it ever asks the permission manager.
const antHeavy = { ...permission, salt: 10n, extraData: mixOf([2, 10, 1]) }; // MSFT's target is under 8%
const unapproved = { ...permission, salt: 12n }; // signed but never approved: Nest revokes it first, then the wallet approves it
const twice = { ...permission, salt: 11n, extraData: mixOf([1, 1, 2], [NVDA.pool, NVDA.pool, MSFT.pool]) }; // NVDA listed twice
const rebalance = (units, buys, memo, perm = permission, sellPool = NVDA.pool) => encodeFunctionData({ abi: rebArt.abi, functionName: "rebalance", args: [perm, sellPool, units, buys, stringToHex(memo, { size: 32 })] });
const asOwner = (fn, args) => ({ from: OWNER, to: ROUTER, data: encodeFunctionData({ abi: routerArt.abi, functionName: fn, args }) });
const op = (data) => ({ from: OPERATOR, to: VIA_SEAT ? seat : reb, data });
const balance = (token, who, label) => [label, { from: deployer, to: token, data: encodeFunctionData({ abi: erc20, functionName: "balanceOf", args: [who] }) }];
const feedFor = (answer) => concat([feedArt.bytecode.object, encodeAbiParameters([{ type: "int256" }], [answer])]);

const setup = [
  ["deploy the rebalancer, reading Nest's deployed router", { from: deployer, data: concat([rebArt.bytecode.object, encodeAbiParameters([{ type: "address" }], [ROUTER])]) }],
  ...(VIA_SEAT ? [
    ["deploy NestAgents in front of the router and this rebalancer", { from: seatMaker, data: concat([seatArt.bytecode.object, encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [ROUTER, reb, OPERATOR])]) }],
    ["router owner makes NestAgents the operator", asOwner("setOperator", [seat])],
  ] : []),
  ...[["NVDA", NVDA], ["ANT", ANT], ["MSFT", MSFT]].filter(([, m]) => !m.fresh).flatMap(([t, m]) => [
    [`${t}'s Chainlink price is over 6 hours old: stand-in at the pool price`, { from: feedMaker, data: feedFor(m.answer) }],
    [`router owner points ${t} at it`, asOwner("setPool", [m.pool, m.priced, true])],
  ]),
  ["create the user's smart wallet", { from: deployer, to: FACTORY, data: encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [owners, 0n] }) }],
  ["fund it with 1 NVDAc", { from: NVDA.pool, to: NVDA.token, data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [wallet, 100_000_000n] }) }],
  ["user adds the permission manager", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [wallet, 0n, encodeFunctionData({ abi: walletAbi, functionName: "addOwnerAddress", args: [SPM] })] }) }],
  ["user lets Nest sell up to 0.5 NVDAc a week into NVDA, ANT, MSFT", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [SPM, 0n, encodeFunctionData({ abi: spmAbi, functionName: "approve", args: [permission] })] }) }],
  ["user also signs a mostly-NVDA mix (10:1:1)", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [SPM, 0n, encodeFunctionData({ abi: spmAbi, functionName: "approve", args: [heavy] })] }) }],
];
const simulate = async (steps, time) => (await client.request({ method: "eth_simulateV1", params: [{ blockStateCalls: [{ ...(time ? { blockOverrides: { time: toHex(time) } } : {}), calls: steps.map(([, c]) => ({ ...c, gas: toHex(15_000_000) })) }], validation: false }, toHex(block.number)] }))[0].calls; // one block for every run: Base makes one every 0.2 s and the pools move
const errorName = (c) => { try { return decodeErrorResult({ abi: [...rebArt.abi, ...spmAbi], data: c.error?.data ?? c.returnData }); } catch { return null; } };

// 1. What 0.2 NVDAc sells for right now: a rebalance that keeps the cash is refused, and its error says the proceeds.
const probe = await simulate([...setup, ["operator keeps the proceeds as cash", op(rebalance(20_000_000n, [{ pool: MSFT.pool, usdcIn: 1_000_000n }], "probe"))]]);
const e = errorName(probe.at(-1));
if (e?.errorName !== "NotReinvested") { console.log("setup or probe failed:", probe.map((c, i) => `${i + 1}:${c.status}`).join(" "), e?.errorName ?? probe.at(-1).error?.message); process.exit(1); }
const proceeds = e.args[1], buy = (proceeds * 995n) / 1000n;
console.log(`0.2 NVDAc sells for ${formatUnits(proceeds, 6)} USDC now; the rebalance buys MSFTc with ${formatUnits(buy, 6)} of it`);

// 2. The rebalance and every refusal, in one block.
const steps = [
  ...setup,
  ["sell floor for 0.2 NVDAc", { from: deployer, to: reb, data: encodeFunctionData({ abi: rebArt.abi, functionName: "floorOf", args: [NVDA.pool, 20_000_000n, true] }) }],
  ["operator sells most of the NVDA under the 10:1:1 mix, past NVDA's target", op(rebalance(45_000_000n, [{ pool: MSFT.pool, usdcIn: (buy * 45n) / 20n }], "overshoot", heavy))],
  ["operator rebalances 0.2 NVDAc into MSFTc", op(rebalance(20_000_000n, [{ pool: MSFT.pool, usdcIn: buy }], "rebalance-1"))],
  ["operator sells 0.3 more NVDAc, all into MSFTc, past MSFT's target", op(rebalance(30_000_000n, [{ pool: MSFT.pool, usdcIn: (buy * 3n) / 2n }], "past-msft"))],
  ["operator sells NVDA under the 10:1:1 mix, where NVDA is now under target", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "under", heavy))],
  ["operator buys MSFTc under a 2:10:1 mix, where MSFT is already over target", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "over-buy", antHeavy))],
  ["operator uses a mix that lists NVDA twice", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "twice", twice))],
  ["a stranger tries", { from: stranger, to: reb, data: rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "stranger") }],
  ["operator sends the same rebalance again", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "rebalance-1"))],
  ["operator buys GOOGL, outside the user's mix", op(rebalance(10_000_000n, [{ pool: GOOGL_POOL, usdcIn: buy / 2n }], "outside"))],
  ["operator buys back the stock it sells", op(rebalance(10_000_000n, [{ pool: NVDA.pool, usdcIn: buy / 2n }], "same"))],
  ["operator keeps the proceeds as cash", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: 1_000_000n }], "cash"))],
  ["operator spends more than the proceeds", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: proceeds }], "overspend"))],
  ["operator sells 0.4 more (over the 0.5 a week)", op(rebalance(40_000_000n, [{ pool: MSFT.pool, usdcIn: buy * 2n }], "too-much"))],
  ["operator uses a permission naming the router", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "wrong-spender", toRouter))],
  ["operator uses a grant that refreshes daily", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "daily", daily))],
  ["operator cancels a grant the wallet never approved", op(encodeFunctionData({ abi: rebArt.abi, functionName: "revoke", args: [unapproved] }))],
  ["the wallet then approves that same grant", { from: user, to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName: "execute", args: [SPM, 0n, encodeFunctionData({ abi: spmAbi, functionName: "approve", args: [unapproved] })] }) }],
  ["operator rebalances under the grant cancelled before approval", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "cancelled-first", unapproved))],
  ["router owner pauses", asOwner("setPaused", [true])],
  ["operator rebalances while paused", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "paused"))],
  ["router owner unpauses", asOwner("setPaused", [false])],
  ["deploy a feed 25% above NVDA's pool price", { from: feedMaker, data: feedFor((nvdaAnswer * 125n) / 100n) }],
  ["router owner points NVDA at it", asOwner("setPool", [NVDA.pool, feeds.far, true])],
  ["operator sells NVDA below that floor", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "far-off"))],
  ["router owner restores NVDA's feed", asOwner("setPool", [NVDA.pool, feeds.NVDA, true])],
  ["router owner stops allowing the NVDA pool", asOwner("setPool", [NVDA.pool, feeds.NVDA, false])],
  ["operator sells on a pool the router no longer allows", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "disallowed"))],
  ["router owner allows it again", asOwner("setPool", [NVDA.pool, feeds.NVDA, true])],
  ["operator relays the user's turn-off", op(encodeFunctionData({ abi: rebArt.abi, functionName: "revoke", args: [permission] }))],
  ["operator rebalances after the turn-off", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "after-off"))],
  balance(NVDA.token, wallet, "wallet NVDAc balance"),
  balance(MSFT.token, wallet, "wallet MSFTc balance"),
  balance(USDC, wallet, "wallet USDC balance"),
  balance(NVDA.token, reb, "rebalancer NVDAc balance"),
  balance(MSFT.token, reb, "rebalancer MSFTc balance"),
  balance(USDC, reb, "rebalancer USDC balance"),
];
const expected = {
  "a stranger tries": "NotOperator", "operator sends the same rebalance again": "AlreadyDone", "operator buys GOOGL, outside the user's mix": "NotInMix",
  "operator buys back the stock it sells": "WrongSide", "operator keeps the proceeds as cash": "NotReinvested", "operator spends more than the proceeds": "OverSpend",
  "operator sells 0.4 more (over the 0.5 a week)": "ExceededSpendPermission", "operator uses a permission naming the router": "BadPermission", "operator uses a grant that refreshes daily": "BadPermission",
  "operator sells most of the NVDA under the 10:1:1 mix, past NVDA's target": "Overshot", "operator sells 0.3 more NVDAc, all into MSFTc, past MSFT's target": "Overshot",
  "operator sells NVDA under the 10:1:1 mix, where NVDA is now under target": "WrongSide", "operator buys MSFTc under a 2:10:1 mix, where MSFT is already over target": "WrongSide",
  "operator uses a mix that lists NVDA twice": "BadMix", "operator rebalances under the grant cancelled before approval": "UnauthorizedSpendPermission",
  "operator rebalances while paused": "IsPaused", "operator sells NVDA below that floor": "Slippage", "operator sells on a pool the router no longer allows": "PoolNotAllowed",
  "operator rebalances after the turn-off": "UnauthorizedSpendPermission",
};
const calls = await simulate(steps);
let ok = true, floor = 0n;
calls.forEach((c, i) => {
  const [name] = steps[i];
  const status = c.status === "0x1" ? "ok" : "reverted";
  let note = "";
  if (name.startsWith("sell floor") && c.status === "0x1") { floor = decodeFunctionResult({ abi: rebArt.abi, functionName: "floorOf", data: c.returnData }); note = `at least ${formatUnits(floor, 6)} USDC`; }
  if (name === "operator rebalances 0.2 NVDAc into MSFTc" && c.status === "0x1") { const got = decodeFunctionResult({ abi: rebArt.abi, functionName: "rebalance", data: c.returnData }); note = `sold for ${formatUnits(got, 6)} USDC, gas ${BigInt(c.gasUsed)}`; if (got < floor) ok = false; }
  if (name.endsWith("balance")) {
    const v = decodeFunctionResult({ abi: erc20, functionName: "balanceOf", data: c.returnData });
    note = name.includes("USDC") ? `${formatUnits(v, 6)} USDC` : `${formatUnits(v, 8)} ${name.split(" ")[1]}`;
    // At the end: the wallet holds 0.8 NVDAc, the MSFTc bought and only the leftover cents; the rebalancer holds nothing.
    const right = name.startsWith("rebalancer") ? v === 0n : name.includes("NVDAc") ? v === 80_000_000n : name.includes("MSFTc") ? v > 0n : v === proceeds - buy;
    if (!right) { ok = false; note += "  <- WRONG"; }
  }
  console.log(`${String(i + 1).padStart(2)}. ${status.padEnd(8)} ${name}${note ? " - " + note : ""}`);
  const want = expected[name];
  if (status === "reverted") {
    const why = errorName(c)?.errorName ?? "an error neither contract names";
    console.log(`    refused: ${why}`);
    if (why !== want) ok = false;
  } else if (want) ok = false;
});
// 3. Seven hours later (the block's clock moved on, nobody updated a feed): nothing trades. First every price is stale;
// then NVDA and MSFT, the two stocks traded, are priced by always-fresh stand-ins and only ANT's price is stale. ANT is
// not traded, but the mix is valued with it, so the rebalance still refuses, naming ANT's feed.
const later = Number(now) + 7 * 3600;
const stale = await simulate([
  ...setup,
  ["seven hours on: operator rebalances", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "stale-all"))],
  ["deploy a feed that is always fresh, at NVDA's pool price", { from: feedMaker, data: feedFor(NVDA.answer) }],
  ["deploy a feed that is always fresh, at MSFT's pool price", { from: feedMaker, data: feedFor(MSFT.answer) }],
  ["router owner points NVDA at it", asOwner("setPool", [NVDA.pool, fakeAt(standIns), true])],
  ["router owner points MSFT at it", asOwner("setPool", [MSFT.pool, fakeAt(standIns + 1), true])],
  ["seven hours on, NVDA and MSFT fresh: only ANT's price is stale", op(rebalance(10_000_000n, [{ pool: MSFT.pool, usdcIn: buy / 2n }], "stale-ant"))],
  balance(NVDA.token, wallet, "wallet NVDAc balance after the stale tries"),
], later);
const staleOf = (c) => { const e = errorName(c); return e?.errorName === "StaleFeed" ? `StaleFeed(${e.args[0]})` : e?.errorName ?? (c.status === "0x1" ? "went through" : "an unnamed error"); };
const s1 = stale[setup.length], s2 = stale[setup.length + 5], nv = decodeFunctionResult({ abi: erc20, functionName: "balanceOf", data: stale.at(-1).returnData });
console.log(`\nSeven hours on: every price stale -> ${staleOf(s1)}; only ANT's (not traded) stale -> ${staleOf(s2)}; the wallet still holds ${formatUnits(nv, 8)} NVDAc`);
if (NVDA.fresh && !staleOf(s1).startsWith("StaleFeed")) ok = false;
if (ANT.fresh && staleOf(s2) !== `StaleFeed(${ANT.feed})`) ok = false;
if (nv !== 100_000_000n) ok = false;
if (!NVDA.fresh || !ANT.fresh) console.log("    (a real feed was already stale now, so the matching seven-hour case is not meaningful and is not counted)");
// 4. Nest's own planner (the operator's planSale) on this wallet: values at the Chainlink prices the contract uses, the
// sell limit's room, and 99.5% of the rehearsed proceeds split by what each stock under target wants, as the operator
// does. Its rebalance must go through against the real contract.
const { planSale } = await import("../../skills/nest/scripts/lib/engine.mjs");
const decimals = parseAbi(["function decimals() view returns (uint8)"]);
const priceOf = async (m) => m.fresh
  ? Number((await client.readContract({ address: m.feed, abi: feedAbi, functionName: "latestRoundData" }))[1]) / 10 ** (await client.readContract({ address: m.feed, abi: decimals, functionName: "decimals" }))
  : Number(m.answer) / 1e8;
const px = { NVDA: await priceOf(NVDA), ANT: await priceOf(ANT), MSFT: await priceOf(MSFT) };
const sale = planSale({ values: { NVDA: px.NVDA, ANT: 0, MSFT: 0 }, targets: { NVDA: 1 / 3, ANT: 1 / 3, MSFT: 1 / 3 }, room: { NVDA: 0.5 * px.NVDA }, minTrade: 0.05 });
const poolOf = { NVDA: NVDA.pool, ANT: ANT.pool, MSFT: MSFT.pool };
const units = BigInt(Math.floor((sale.usd / px.NVDA) * 1e8));
const pprobe = await simulate([...setup, ["planned sale, rehearsed with a one-cent buy", op(rebalance(units, [{ pool: poolOf[sale.wants[0].ticker], usdcIn: 10_000n }], "plan-probe"))]]);
const got = errorName(pprobe.at(-1));
let planned = "its probe did not name the proceeds";
if (got?.errorName === "NotReinvested") {
  const total = (got.args[1] * 995n) / 1000n, want = sale.wants.reduce((t, x) => t + BigInt(Math.round(x.usd * 1e6)), 0n);
  let left = total;
  const buys = sale.wants.map((x, i) => { const usdcIn = i === sale.wants.length - 1 ? left : (total * BigInt(Math.round(x.usd * 1e6))) / want; left -= usdcIn; return { pool: poolOf[x.ticker], usdcIn }; });
  const run = await simulate([...setup, ["the planner's rebalance", op(rebalance(units, buys, "planned"))]]);
  planned = run.at(-1).status === "0x1" ? "went through" : `refused: ${errorName(run.at(-1))?.errorName ?? "an unnamed error"}`;
  console.log(`\nThe planner sells ${formatUnits(units, 8)} NVDAc (${sale.wants.map((x) => x.ticker).join(" and ")} under target) for ${formatUnits(got.args[1], 6)} USDC and buys ${buys.map((b) => formatUnits(b.usdcIn, 6)).join(" + ")} USDC: ${planned}`);
} else console.log(`\nThe planner's sale: ${planned} (${got?.errorName ?? pprobe.at(-1).status})`);
if (planned !== "went through") ok = false;
console.log(ok ? "\nPASS: the rebalancer behaves as intended on Base mainnet state, against Nest's deployed router" : "\nFAIL");
process.exit(ok ? 0 : 1);
