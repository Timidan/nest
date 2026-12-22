import { concat, createPublicClient, decodeAbiParameters, decodeErrorResult, encodeAbiParameters, http, keccak256, parseAbi, stringToHex, toHex, type Hex } from "viem";
import { base } from "viem/chains";
import { POOLS } from "./pools.ts";

// Base mainnet addresses and the pieces every part of Nest shares: the app, the API routes and the operator loop.
export const RPC = process.env.BASE_RPC_URL ?? "https://base-rpc.publicnode.com";
export const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
export const SPM = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad" as const; // Coinbase SpendPermissionManager
export const ROUTER = process.env.NEXT_PUBLIC_ROUTER as Hex | undefined; // set once the builder deploys
export const POOL = process.env.NEXT_PUBLIC_PRIVATE_POOL as Hex | undefined; // the private pay-in pool, once deployed
export const REBALANCER = process.env.NEXT_PUBLIC_REBALANCER as Hex | undefined; // NestRebalancer, once deployed
// NestAgents, the router's operator once the owner switches to it: the server's buys, rebalances and turn-offs go
// through it, and a Nest wallet approves outside agents there. Unset, the server calls the router and rebalancer directly.
export const AGENTS = process.env.NEXT_PUBLIC_AGENTS as Hex | undefined;
export const AGENTS_FROM = BigInt(process.env.NEXT_PUBLIC_AGENTS_FROM_BLOCK ?? 0); // its deploy block, where its log scan starts
// NestSeller: approves and carries out, in one transaction, a sell order the wallet signed (a one-time stock spend
// permission); Nest's operator sends it and pays the gas. Server only: the order to sign comes from /api/sell.
export const SELLER = process.env.SELLER as Hex | undefined;
export const sellerAbi = parseAbi([
  "struct SpendPermission { address account; address spender; address token; uint160 allowance; uint48 period; uint48 start; uint48 end; uint256 salt; bytes extraData; }",
  "function sell(SpendPermission permission, bytes signature, address pool) returns (uint256 proceeds)",
  "event Sold(address indexed account, address indexed stock, uint256 units, uint256 proceeds)",
  "error IsPaused()", "error BadPermission()", "error BadAmount()", "error PoolNotAllowed(address pool)", "error WrongPool(address pool)",
  "error ShortTransfer()", "error PartialFill(uint256 paid, uint256 asked)", "error Slippage(uint256 out, uint256 minOut)", "error NoFeed(address pool)", "error BadFeed(address feed)",
  // Coinbase's permission manager, which sell() calls
  "error InvalidSignature()", "error ExceededSpendPermission(uint256 value, uint256 allowance)", "error AfterSpendPermissionEnd(uint48 currentTimestamp, uint48 end)",
]);
export const agentsAbi = parseAbi([
  "function setAgent(address agent, uint8 rights)",
  "function rightsOf(address account, address agent) view returns (uint8)",
  "event AgentSet(address indexed account, address indexed agent, uint8 rights)",
  "error NotAllowed()",
  "error SameKey()",
]);
// Refusals that mean the server is not wired to the router as it expects (mid switch-over, or a key rotation), never
// anything about the payment: NotOperator (router or rebalancer), NotAllowed and SameKey (NestAgents). Payments wait.
export const WIRING = new Set(["0x7c214f04", "0x3d693ada", "0x65f1f9fc"]);
export const BASESCAN = "https://basescan.org";

export const publicClient = createPublicClient({ chain: base, transport: http(RPC) });

export const routerAbi = parseAbi([
  "struct SpendPermission { address account; address spender; address token; uint160 allowance; uint48 period; uint48 start; uint48 end; uint256 salt; bytes extraData; }",
  "struct Leg { address pool; uint256 usdcIn; uint256 minOut; }",
  "function invest(SpendPermission permission, Leg[] legs, bytes32 memo)",
  "function floorOut(address pool, uint256 usdcIn) view returns (uint256)",
  "function setPool(address pool, address feed, bool allowed)",
  "function revoke(SpendPermission permission)",
  "function invested(bytes32 memo) view returns (bool)",
  "function allowedPool(address pool) view returns (bool)",
  "function paused() view returns (bool)",
  "event Invested(address indexed account, address indexed stock, uint256 usdcIn, uint256 stockOut, bytes32 memo)",
]);

export const spmAbi = parseAbi([
  "struct SpendPermission { address account; address spender; address token; uint160 allowance; uint48 period; uint48 start; uint48 end; uint256 salt; bytes extraData; }",
  "function approveWithSignature(SpendPermission spendPermission, bytes signature) returns (bool)",
  "function approve(SpendPermission spendPermission) returns (bool)",
  "function isApproved(SpendPermission spendPermission) view returns (bool)",
  "function isRevoked(SpendPermission spendPermission) view returns (bool)",
  "function getCurrentPeriod(SpendPermission spendPermission) view returns ((uint48 start, uint48 end, uint160 spend))",
  "function getHash(SpendPermission spendPermission) view returns (bytes32)",
]);

/** NestRebalancer: sells some of an over-target stock and buys the user's own signed mix with the proceeds, in one transaction. */
export const rebalancerAbi = parseAbi([
  "struct SpendPermission { address account; address spender; address token; uint160 allowance; uint48 period; uint48 start; uint48 end; uint256 salt; bytes extraData; }",
  "struct Buy { address pool; uint256 usdcIn; }",
  "function rebalance(SpendPermission permission, address sellPool, uint256 units, Buy[] buys, bytes32 memo) returns (uint256 proceeds)",
  "function revoke(SpendPermission permission)",
  "function done(bytes32 memo) view returns (bool)",
  "event Rebalanced(address indexed account, address indexed sold, uint256 units, uint256 proceeds, uint256 reinvested, bytes32 memo)",
  "event Bought(address indexed account, address indexed stock, uint256 usdcIn, uint256 stockOut, bytes32 memo)",
  "error IsPaused()", "error StaleFeed(address feed)", "error NoFeed(address pool)", "error PoolNotAllowed(address pool)",
  "error WrongSide(address pool)", "error Overshot(address pool)", "error NotCloser(uint256 before, uint256 afterward)",
  "error OverSpend(uint256 spent, uint256 proceeds)", "error NotReinvested(uint256 spent, uint256 proceeds)", "error Slippage(uint256 out, uint256 minOut)",
  "error PartialFill(uint256 paid, uint256 asked)", "error AlreadyDone(bytes32 memo)", "error BadMix()", "error BadPermission()", "error NotInMix(address stock)",
  "error ExceededSpendPermission(uint256 value, uint256 allowance)", "error UnauthorizedSpendPermission()",
]);

/** A rule's mix as signed into a sell limit: the picks' pools in rule order and each pick's weight. */
export const mixData = (picked: string[], weights: number[]) =>
  encodeAbiParameters([{ type: "address[]" }, { type: "uint16[]" }], [picked.map((t) => POOLS[t].pool), weights]);

/** What the user signs to stop Nest selling for them, or to ask for a rebalance now. Free, like turning off a rule. */
export const sellingMessage = (what: "Stop selling" | "Rebalance now" | "Connect Telegram" | "Disconnect Telegram", account: string, signedAt: string) => `${what} with Nest for ${account.toLowerCase()}\nSigned ${signedAt}`;

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

const ROUTER_ERRORS = [
  { type: "error", name: "Slippage", inputs: [{ type: "uint256" }, { type: "uint256" }] },
  { type: "error", name: "NotPicked", inputs: [{ type: "address" }] },
  { type: "error", name: "IsPaused", inputs: [] },
  { type: "error", name: "BadFeed", inputs: [{ type: "address" }] },
  { type: "error", name: "AlreadyInvested", inputs: [{ type: "bytes32" }] },
  { type: "error", name: "PartialFill", inputs: [{ type: "uint256" }, { type: "uint256" }] },
] as const;

/** Why the router or the permission manager refused, in the words the app shows. */
export function reasonFor(data: Hex | undefined): string {
  try {
    const { errorName } = decodeErrorResult({ abi: [...routerAbi, ...ROUTER_ERRORS], data: data ?? "0x" });
    if (errorName === "Slippage") return "The price moved too far from the market price. Kept as USDC.";
    if (errorName === "NotPicked") return "That stock is not one you picked. Kept as USDC.";
    if (errorName === "IsPaused") return "Investing is paused for now. Kept as USDC.";
    if (errorName === "BadFeed") return "The stock's reference price is unavailable. Kept as USDC.";
    if (errorName === "AlreadyInvested") return "This payment was already invested.";
    if (errorName === "PartialFill") return "The pool could not fill this buy in full. Kept as USDC.";
    return `Refused (${errorName}). Kept as USDC.`;
  } catch {
    return "Your weekly limit or permission did not allow it. Kept as USDC.";
  }
}

/** ERC-8021 attribution: appended to calldata so Base credits the transaction to our builder code. */
export function builderSuffix(code = process.env.NEXT_PUBLIC_BUILDER_CODE ?? process.env.BUILDER_CODE ?? ""): Hex {
  if (!code) return "0x";
  return concat([stringToHex(code), toHex(code.length, { size: 1 }), "0x00", "0x80218021802180218021802180218021"]);
}

// Who may turn a rule on: anyone. Setting SIGNUPS=team closes it to our own wallets (TEAM_ACCOUNTS), for a private run;
// every account that joins costs the operator network fees. Server side only; the browser never sees these.
const TEAM = new Set((process.env.TEAM_ACCOUNTS ?? "").toLowerCase().split(",").filter(Boolean));
export const isTeam = (account: string) => TEAM.has(account.toLowerCase());
export const mayJoin = (account: string) => process.env.SIGNUPS !== "team" || isTeam(account);

/** What the user signs to put a name on their public pay link, or to take it off (an empty name). Free, like the others. */
export const nameMessage = (account: string, name: string, signedAt: string) => `${name ? `Show the name "${name}" on` : "Remove the name from"} my Nest pay link\nWallet ${account.toLowerCase()}\nSigned ${signedAt}`;

/** What the user signs to turn their rule off. Signing is free: it proves the account asked, and the operator relays the revoke. */
export const offMessage = (account: string, hash: string, signedAt: string) => `Turn off Nest for ${account.toLowerCase()}\nPermission ${hash}\nSigned ${signedAt}`;

/** One memo per deposit, from where the deposit sits on chain, so a resend can find the first attempt's Invested event. */
export const memoFor = (txHash: Hex, logIndex: number) =>
  keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [txHash, BigInt(logIndex)]));

const RULE_FIELDS = [{ type: "address[]" }, { type: "uint16" }, { type: "uint8[]" }, { type: "bool" }] as const;

/**
 * The rule as signed into the spend permission's extraData. The picked stocks come first: the router reads them and
 * refuses any other stock. The split (basis points kept), each pick's weight, and whether to wait for Base to settle a
 * payment before buying it follow. The router does not read those,
 * but because the wallet signs them, nobody can save a different split or mix against the user's signature.
 */
export const ruleData = (tokens: Hex[], keepBps: number, weights: number[], settled = false) => encodeAbiParameters(RULE_FIELDS, [tokens, keepBps, weights, settled]);
export function readRuleData(data: Hex) {
  const [tokens, keepBps, weights, settled] = decodeAbiParameters(RULE_FIELDS, data);
  return { tokens: [...tokens], keepBps, weights: [...weights], settled };
}
