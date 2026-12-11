import { NextResponse } from "next/server";
import { concat, decodeErrorResult, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, isAddress, parseAbi, toHex, type Hex } from "viem";
import { randomBytes } from "node:crypto";
import { builderSuffix, erc20Abi, publicClient, SELLER, USDC } from "@/lib/chain";
import { POOLS } from "@/lib/pools";
import { STOCKS } from "@/lib/stocks";

// Prices a sale and hands back the sell order for the wallet to sign. The sale is rehearsed from the wallet on Base's
// live state, on the pool Nest sells on, to set the least USDC to accept. The order is a one-time spend permission for
// NestSeller: exactly these shares, at least that USDC, to this wallet, within the hour. Signing it costs nothing;
// /api/sell/order takes the signature and Nest's operator carries it out and pays the gas. Nothing is saved here.
export const dynamic = "force-dynamic";

const SWAP_ROUTER = "0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418" as const; // Aerodrome Slipstream SwapRouter for Nest's pools (factory 0x9CB2)
const FRESH_AGE = 6 * 3600, MAX_AGE = 4 * 86400, FRESH_BAND = 300n, STALE_BAND = 800n; // the router's own price bands
const abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "struct Params { address tokenIn; address tokenOut; int24 tickSpacing; address recipient; uint256 deadline; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }",
  "function exactInputSingle(Params params) payable returns (uint256 amountOut)",
  "function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)",
  "function decimals() view returns (uint8)",
  "error STF()",
  "error TooLittleReceived()",
]);
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const SMALLEST = 500_000n; // $0.50: each sale costs Nest a transaction
const LIFE = 3600; // an order lapses an hour after it is priced

// ponytail: one process, so the cap lives in memory; it protects the RPC the operator shares.
let minute = 0, used = 0;

export async function POST(req: Request) {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) { minute = now; used = 0; }
  if (++used > 30) return fail("Too many requests. Try again in a minute.", 429);
  if (!SELLER) return fail("Selling from Nest is not switched on yet.", 503);
  const b = (await req.json().catch(() => ({}))) as { account?: string; ticker?: string; share?: number };
  const stock = STOCKS.find((s) => s.ticker === b.ticker), pool = b.ticker ? POOLS[b.ticker] : undefined;
  if (!b.account || !isAddress(b.account)) return fail("Connect your wallet first.");
  if (!stock || !pool) return fail("Nest can't sell that stock.");
  if (!stock.navFeed) return fail(`${stock.ticker}c has no Chainlink price, so Nest can't check a sale of it.`);
  const share = b.share === 25 || b.share === 50 ? BigInt(b.share) : 100n;
  const account = b.account as Hex;

  const [held, [, answer, , updatedAt], decimals] = await Promise.all([
    publicClient.readContract({ address: stock.token, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
    publicClient.readContract({ address: stock.navFeed, abi, functionName: "latestRoundData" }),
    publicClient.readContract({ address: stock.navFeed, abi, functionName: "decimals" }),
  ]);
  const units = (held * share) / 100n;
  if (units === 0n) return fail(`This wallet holds no ${stock.ticker}c.`);
  const age = Math.floor(Date.now() / 1000) - Number(updatedAt);
  if (answer <= 0n || age > MAX_AGE) return fail(`${stock.ticker}c's Chainlink price is unavailable, so Nest won't price a sale. Try again later.`);
  const band = age <= FRESH_AGE ? FRESH_BAND : STALE_BAND;
  // The Chainlink value of the shares (8 decimals) in USDC (6 decimals), less the band, rounded up.
  const den = 100n * 10n ** BigInt(decimals) * 10_000n;
  const floor = (units * answer * (10_000n - band) + den - 1n) / den;

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 30 * 60);
  const approve = { to: stock.token, data: encodeFunctionData({ abi, functionName: "approve", args: [SWAP_ROUTER, units] }) };
  const swap = (min: bigint) => ({
    to: SWAP_ROUTER,
    data: concat([encodeFunctionData({ abi, functionName: "exactInputSingle", args: [{ tokenIn: stock.token, tokenOut: USDC, tickSpacing: pool.tickSpacing, recipient: account, deadline, amountIn: units, amountOutMinimum: min, sqrtPriceLimitX96: 0n }] }), builderSuffix()]),
  });
  const [block] = (await publicClient.request({
    method: "eth_simulateV1" as never,
    params: [{ blockStateCalls: [{ calls: [approve, swap(floor)].map((c) => ({ from: account, ...c, gas: toHex(2_000_000) })) }], validation: false }, "latest"] as never,
  })) as { calls: { status: Hex; gasUsed: Hex; returnData: Hex; error?: { data?: Hex } }[] }[];
  const sold = block.calls[1];
  if (block.calls[0].status !== "0x1" || sold.status !== "0x1") {
    let name = "";
    try { name = decodeErrorResult({ abi, data: sold.error?.data ?? "0x" }).errorName; } catch {}
    return fail(name === "TooLittleReceived"
      ? `The pool would pay more than ${band === FRESH_BAND ? "3" : "8"}% under the Chainlink price for this sale. Try a smaller amount or later.`
      : `Base refused this sale in a trial run, so nothing was sent. Try again in a minute.`, 409);
  }
  const quoted = decodeFunctionResult({ abi, functionName: "exactInputSingle", data: sold.returnData });
  if (quoted < SMALLEST) return fail(share === 100n ? `This holding sells for about $${(Number(quoted) / 1e6).toFixed(2)}, under $0.50, the smallest sale Nest carries out. It stays in your wallet.` : "Nest sells at least $0.50 at a time. Choose a larger share.");
  const near = (quoted * 99n) / 100n; // 1% under the trial fill, never under the Chainlink floor
  const min = near > floor ? near : floor;
  const start = Math.floor(Date.now() / 1000) - 60; // a minute back, for clocks a little ahead of Base
  const order = { spender: SELLER, token: stock.token, allowance: String(units), start, end: start + 60 + LIFE, salt: `0x${randomBytes(32).toString("hex")}`, extraData: encodeAbiParameters([{ type: "uint256" }], [min]) };
  return NextResponse.json({ units: Number(units) / 1e8, quoted: Number(quoted) / 1e6, min: Number(min) / 1e6, stale: band === STALE_BAND, order });
}
