import { concat, decodeEventLog, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, getContractAddress, parseAbi, stringToHex, toHex, type Hex } from "viem";
import { builderSuffix, publicClient, reasonFor, routerAbi, ruleData, SPM, spmAbi, USDC } from "./chain.ts";
import { POOLS } from "./pools.ts";
import { planInvestment, weightOf, type Rule } from "./rules.ts";
import { ROUTER_CREATION_CODE } from "./routerCode.ts";
import { STOCKS } from "./stocks.ts";

// One payment, rehearsed on Base's live state. Inside a single eth_simulateV1 call Nest's router is deployed, a fresh
// Coinbase smart wallet receives the payment and approves the spend permission, and the operator invests by the rule.
// The pools, prices, stock tokens and Chainlink feeds are the real ones at that block. Nothing is signed, sent or stored.
const OPERATOR = "0x00000000000000000000000000000000d3a1e7e5"; // deploys and operates the router, inside the simulation only
const USER = "0x0000000000000000000000000000000000005e55"; // owns the simulated wallet
const WALLET_FACTORY = "0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a"; // Coinbase smart wallet factory
const POOL_FACTORY = "0x9CB220581b91b0C83223012FE69688b92aD07a76"; // Aerodrome Slipstream
const PAYER = POOLS.MU.pool as Hex; // holds USDC and is never bought from (Micron has no price feed), so it stands in for the payer

const simAbi = parseAbi([
  "function createAccount(bytes[] owners, uint256 nonce) returns (address)",
  "function getAddress(bytes[] owners, uint256 nonce) view returns (address)",
  "function execute(address target, uint256 value, bytes data)",
  "function addOwnerAddress(address owner)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)",
]);
const owners = [encodeAbiParameters([{ type: "address" }], [USER])];
const OWNER: Hex = "0x000000000000000000000000000000000000a11c"; // deploys and allows pools here; never the operator, as on Base
const router = getContractAddress({ from: OWNER, nonce: 0n });
let wallet: Hex | undefined;

export type RehearsedLeg = { ticker: string; usdcIn: number; tokens: number; price: number; ref: number | null }; // dollars; price and ref are per token
export type Rehearsal = { block: number; at: number; kept: number; invested: number; legs: RehearsedLeg[]; gas: number } | { skipped: string };

/** `amount`, `spent` and `held` are USDC base units, as in planInvestment. */
export async function rehearsePayment(amount: number, rule: Rule, spent: number, held: Record<string, number>): Promise<Rehearsal> {
  const plan = planInvestment(amount, rule, spent, 0, held);
  if (!plan.legs.length) return { skipped: plan.skipped ?? "Nothing to invest." };
  wallet ??= await publicClient.readContract({ address: WALLET_FACTORY, abi: simAbi, functionName: "getAddress", args: [owners, 0n] });
  const stock = (t: string) => STOCKS.find((s) => s.ticker === t)!;
  const now = Math.floor(Date.now() / 1000);
  const permission = {
    account: wallet, spender: router, token: USDC, allowance: BigInt(rule.weeklyCap), period: 604_800, start: now - 60, end: now + 30 * 86_400, salt: 0n,
    extraData: ruleData(rule.stocks.map((t) => stock(t).token), rule.keepBps, rule.stocks.map((t) => weightOf(rule, t))),
  };
  const legs = plan.legs.map((l) => ({ pool: POOLS[l.ticker].pool as Hex, usdcIn: BigInt(l.usdcIn), minOut: 1n }));
  const asWallet = (target: Hex, data: Hex) => ({ from: USER, to: wallet, data: encodeFunctionData({ abi: simAbi, functionName: "execute", args: [target, 0n, data] }) });
  const setup = [
    { from: OWNER, data: concat([ROUTER_CREATION_CODE, encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }], [SPM, USDC, POOL_FACTORY, OPERATOR])]) },
    ...plan.legs.map((l) => ({ from: OWNER, to: router, data: encodeFunctionData({ abi: routerAbi, functionName: "setPool", args: [POOLS[l.ticker].pool as Hex, stock(l.ticker).navFeed!, true] }) })),
    { from: OPERATOR, to: WALLET_FACTORY, data: encodeFunctionData({ abi: simAbi, functionName: "createAccount", args: [owners, 0n] }) },
    { from: PAYER, to: USDC, data: encodeFunctionData({ abi: simAbi, functionName: "transfer", args: [wallet, BigInt(amount)] }) },
    asWallet(wallet, encodeFunctionData({ abi: simAbi, functionName: "addOwnerAddress", args: [SPM] })),
    asWallet(SPM, encodeFunctionData({ abi: spmAbi, functionName: "approve", args: [permission] })),
  ];
  const invest = { from: OPERATOR, to: router, data: concat([encodeFunctionData({ abi: routerAbi, functionName: "invest", args: [permission, legs, stringToHex("rehearsal", { size: 32 })] }), builderSuffix()]) };
  const feeds = plan.legs.map((l) => ({ from: OPERATOR, to: stock(l.ticker).navFeed!, data: encodeFunctionData({ abi: simAbi, functionName: "latestRoundData" }) }));

  const [block] = (await publicClient.request({
    method: "eth_simulateV1" as never,
    params: [{ blockStateCalls: [{ calls: [...setup, invest, ...feeds].map((c) => ({ ...c, gas: toHex(15_000_000) })) }], validation: false }, "latest"] as never,
  })) as { number: Hex; timestamp: Hex; calls: { status: Hex; gasUsed: Hex; returnData: Hex; logs: { address: Hex; topics: Hex[]; data: Hex }[]; error?: { data?: Hex } }[] }[];
  if (block.calls.slice(0, setup.length).some((c) => c.status !== "0x1")) throw new Error("The rehearsal could not be set up on Base.");
  const bought = block.calls[setup.length];
  if (bought.status !== "0x1") return { skipped: reasonFor(bought.error?.data) };

  const outs = bought.logs
    .filter((l) => l.address.toLowerCase() === router.toLowerCase())
    .map((l) => { try { return decodeEventLog({ abi: routerAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }); } catch { return null; } })
    .filter((e) => e?.eventName === "Invested")
    .map((e) => Number((e!.args as { stockOut: bigint }).stockOut) / 1e8);
  const refs = block.calls.slice(setup.length + 1).map((c) => (c.status === "0x1" ? Number(decodeFunctionResult({ abi: simAbi, functionName: "latestRoundData", data: c.returnData })[1]) / 1e8 : null)); // Chainlink USD feeds use 8 decimals
  return {
    block: Number(block.number), at: Number(block.timestamp) * 1000, kept: plan.kept / 1e6, invested: (amount - plan.kept) / 1e6, gas: Number(bought.gasUsed),
    legs: plan.legs.map((l, i) => ({ ticker: l.ticker, usdcIn: l.usdcIn / 1e6, tokens: outs[i], price: l.usdcIn / 1e6 / outs[i], ref: refs[i] })),
  };
}
