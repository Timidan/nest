// The switch to agent seats, run on real Base mainnet state with eth_simulateV1 (nothing is sent: no keys, no funds).
// Nest's deployed router and rebalancer, their real owner and server addresses (used only inside the simulation), and
// the team's Nest wallet with the rule it really signed. Deploys NestAgents, makes it the router's operator, then
// proves: the server's old direct path stops and its path through the seat works; an agent can buy for the wallet
// only after the wallet seats it, only the wallet's picks, only for that wallet, only the rights it was given, never a
// turn-off, and not after it is removed; its memo cannot collide with the server's; the owner can switch back.
// Usage: (cd contracts && forge build) && node contracts/script/simulate-agents.mjs
import { readFileSync } from "node:fs";
import { concat, createPublicClient, decodeErrorResult, encodeAbiParameters, encodeFunctionData, getContractAddress, http, parseAbi, stringToHex, toHex } from "viem";
import { base } from "viem/chains";
import { nestRule, seatInvestData } from "../../skills/nest/scripts/lib/nest.mjs";

const RPC = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";
const ROUTER = "0xac124f448e135DC460ffa08aA8b3C68E7b093c55", REBALANCER = "0xe91D5807CB4a691bA91e56e05332c26649E1BC7b";
const OWNER = "0xf2544678Fc5449b5Bd4E69A7419E1aD2d205CEe6", SERVER = "0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", WALLET = "0xea42d3b1364c86daf72d42e9e049dd5c44974a2c";
const NVDA = { token: "0xb20000000000000000000078ee7ce2fE4908108C", pool: "0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC" };
const ANT = { token: "0xb20000000000000000000016e38fd364d271ba28", pool: "0x599C4225FE90214795a0be228D20d7680f8CED15" };
const MSFT_POOL = "0x2740C0faAb738F6e346e545fDE02aEF9B1A01ee7";
const deployer = "0x00000000000000000000000000000000000de902", agent = "0x00000000000000000000000000000000000ba4c4", stranger = "0x000000000000000000000000000000000000bad1";

const art = (p) => JSON.parse(readFileSync(new URL(`../out/${p}`, import.meta.url)));
const seatArt = art("NestAgents.sol/NestAgents.json"), routerArt = art("StockRouter.sol/StockRouter.json"), rebArt = art("NestRebalancer.sol/NestRebalancer.json");
const spmErrors = parseAbi(["error UnauthorizedSpendPermission()", "error ExceededSpendPermission(uint256 value, uint256 allowance)", "error ZeroValue()"]);
const errorsAbi = [...seatArt.abi, ...routerArt.abi, ...rebArt.abi, ...spmErrors].filter((x) => x.type === "error");
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const client = createPublicClient({ chain: base, transport: http(RPC) });

const block = await client.getBlock();
const { permission } = await nestRule(WALLET, Number(block.timestamp));
const seat = getContractAddress({ from: deployer, nonce: 0n });
const floor = (pool, usdcIn) => client.readContract({ address: ROUTER, abi: routerArt.abi, functionName: "floorOut", args: [pool, usdcIn], blockNumber: block.number });
const leg = async (s, usd) => ({ pool: s.pool, usdcIn: usd, minOut: await floor(s.pool, usd) });
const [nvdaLeg, antLeg] = await Promise.all([leg(NVDA, 1_000_000n), leg(ANT, 1_000_000n)]);
const msftLeg = { pool: MSFT_POOL, usdcIn: 1_000_000n, minOut: 1n };
const memo = stringToHex("payment-1", { size: 32 });

const SUFFIX = "62635f7137316c6d3573350b0080218021802180218021802180218021"; // Nest's builder code, as the server and the skill append it
const call = (from, to, abi, functionName, args) => ({ from, to, data: encodeFunctionData({ abi, functionName, args }) });
const viaSeat = (from, legs, m = memo, p = permission) => call(from, seat, seatArt.abi, "invest", [p, legs, m]);
const read = (to, abi, functionName, args) => ({ from: deployer, to, data: encodeFunctionData({ abi, functionName, args }), read: { abi, functionName } });
const bal = (token) => read(token, erc20, "balanceOf", [WALLET]);
const otherAccount = { ...permission, account: stranger };
const sellLike = { ...permission, spender: REBALANCER, token: NVDA.token, period: 604800 }; // any sell grant; never signed

// [name, call, expected: "ok" | error name]
const steps = [
  ["deploy NestAgents for the live router, rebalancer and server key", { from: deployer, data: concat([seatArt.bytecode.object, encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [ROUTER, REBALANCER, SERVER])]) }, "ok"],
  ["a stranger cannot change the server key", call(stranger, seat, seatArt.abi, "setServer", [stranger]), "NotOwner"],
  ["router owner makes the seat the operator", call(OWNER, ROUTER, routerArt.abi, "setOperator", [seat]), "ok"],
  ["fund the team wallet with 5 USDC (simulation only)", call(NVDA.pool, USDC, erc20, "transfer", [WALLET, 5_000_000n]), "ok"],
  ["the server's old direct path now stops", call(SERVER, ROUTER, routerArt.abi, "invest", [permission, [nvdaLeg], memo]), "NotOperator"],
  ["NVDAc held before", bal(NVDA.token), "ok"],
  ["the server buys $1 of NVIDIA through the seat, builder code appended", { ...viaSeat(SERVER, [nvdaLeg]), data: viaSeat(SERVER, [nvdaLeg]).data + SUFFIX }, "ok"],
  ["NVDAc held after the server's buy", bal(NVDA.token), "ok"],
  ["the server's memo is recorded as sent", read(ROUTER, routerArt.abi, "invested", [memo]), "ok"],
  ["an agent the wallet never seated is refused", viaSeat(agent, [antLeg], stringToHex("agent-1", { size: 32 })), "NotAllowed"],
  ["the Nest wallet seats the agent to invest only", call(WALLET, seat, seatArt.abi, "setAgent", [agent, 1]), "ok"],
  ["the wallet cannot seat Nest's server as an agent", call(WALLET, seat, seatArt.abi, "setAgent", [SERVER, 1]), "BadAgent"],
  ["ANTc held before", bal(ANT.token), "ok"],
  ["the agent buys $1 of Anthropic for the wallet, reusing the server's memo text, with the skill's own calldata", { from: agent, to: seat, data: seatInvestData(permission, [antLeg], memo) + SUFFIX }, "ok"],
  ["ANTc held after the agent's buy (it lands in the Nest wallet)", bal(ANT.token), "ok"],
  ["the agent cannot buy a stock the wallet did not pick", viaSeat(agent, [msftLeg], stringToHex("agent-2", { size: 32 })), "NotPicked"],
  ["the agent cannot act for a wallet that did not seat it", viaSeat(agent, [antLeg], stringToHex("agent-3", { size: 32 }), otherAccount), "NotAllowed"],
  ["the agent cannot rebalance without that right", call(agent, seat, seatArt.abi, "rebalance", [sellLike, NVDA.pool, 1n, [{ pool: ANT.pool, usdcIn: 1n }], memo]), "NotAllowed"],
  ["the agent cannot turn the wallet's permission off", call(agent, seat, seatArt.abi, "revoke", [permission]), "NotAllowed"],
  ["the wallet adds the rebalance right", call(WALLET, seat, seatArt.abi, "setAgent", [agent, 3]), "ok"],
  ["the rebalancer accepts the seat as operator (gets past its gate to the permission check)", call(agent, seat, seatArt.abi, "rebalance", [{ ...sellLike, period: 86400 }, NVDA.pool, 1n, [{ pool: ANT.pool, usdcIn: 1n }], memo]), "BadPermission"],
  ["the wallet removes the agent", call(WALLET, seat, seatArt.abi, "setAgent", [agent, 0]), "ok"],
  ["a removed agent is refused", viaSeat(agent, [antLeg], stringToHex("agent-4", { size: 32 })), "NotAllowed"],
  ["router owner switches back to the server key", call(OWNER, ROUTER, routerArt.abi, "setOperator", [SERVER]), "ok"],
  ["the server's direct path works again", call(SERVER, ROUTER, routerArt.abi, "invest", [permission, [nvdaLeg], stringToHex("payment-2", { size: 32 })]), "ok"],
  ["router owner switches to the seat again", call(OWNER, ROUTER, routerArt.abi, "setOperator", [seat]), "ok"],
  ["the wallet seats an agent that later becomes the server key", call(WALLET, seat, seatArt.abi, "setAgent", [stranger, 1]), "ok"],
  ["router owner rotates the server key to that agent's key", call(OWNER, seat, seatArt.abi, "setServer", [stranger]), "ok"],
  ["the wallet can still remove that seat", call(WALLET, seat, seatArt.abi, "setAgent", [stranger, 0]), "ok"],
  ["router owner rotates the server key back", call(OWNER, seat, seatArt.abi, "setServer", [SERVER]), "ok"],
  ["the server relays a turn-off through the seat", call(SERVER, seat, seatArt.abi, "revoke", [permission]), "ok"],
  ["router owner proposes a new owner key", call(OWNER, ROUTER, routerArt.abi, "transferOwnership", [stranger]), "ok"],
  ["the seat refuses that pending owner as its server key", call(OWNER, seat, seatArt.abi, "setServer", [stranger]), "SameKey"],
  ["router owner proposes the server key as owner", call(OWNER, ROUTER, routerArt.abi, "transferOwnership", [SERVER]), "ok"],
  ["the server key accepts (the router sees the seat as operator)", call(SERVER, ROUTER, routerArt.abi, "acceptOwnership", []), "ok"],
  ["the seat then refuses that key as server: one key never both trades and owns", viaSeat(SERVER, [nvdaLeg], stringToHex("payment-3", { size: 32 })), "SameKey"],
];

const results = (await client.request({ method: "eth_simulateV1", params: [{ blockStateCalls: [{ calls: steps.map(([, c]) => ({ from: c.from, to: c.to, data: c.data, gas: toHex(15_000_000) })) }], validation: false }, toHex(block.number)] }))[0].calls;
let failed = 0, held = {};
results.forEach((r, i) => {
  const [name, c, want] = steps[i];
  let got = "ok", note = "";
  if (r.status !== "0x1") {
    const data = r.error?.data ?? r.returnData;
    try { got = decodeErrorResult({ abi: errorsAbi, data }).errorName; } catch { got = `revert ${data?.slice(0, 10)}`; }
  } else if (c.read) {
    const v = BigInt(r.returnData === "0x" ? 0 : r.returnData);
    note = c.read.functionName === "invested" ? String(v === 1n) : String(v);
    if (name.endsWith("before")) held[name.slice(0, 5)] = v;
    if (name.includes("after")) { const d = v - (held[name.slice(0, 5)] ?? 0n); note = `+${d} units`; if (d <= 0n) got = "nothing arrived"; }
    if (c.read.functionName === "invested" && v !== 1n) got = "memo not recorded";
  } else if (name.includes("buys")) note = `gas ${BigInt(r.gasUsed)}`;
  const pass = got === want;
  if (!pass) failed++;
  console.log(`${String(i + 1).padStart(2)}. ${pass ? "pass" : "FAIL"} ${name}: ${got}${note ? ` (${note})` : ""}${pass ? "" : ` — expected ${want}`}`);
});
console.log(failed ? `${failed} step(s) failed` : `all ${steps.length} steps as expected, at block ${block.number}`);
process.exit(failed ? 1 : 0);
