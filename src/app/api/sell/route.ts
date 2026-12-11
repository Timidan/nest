import { NextResponse } from "next/server";
import { concat, decodeErrorResult, decodeFunctionResult, encodeFunctionData, isAddress, parseAbi, toHex, type Hex } from "viem";
import { builderSuffix, erc20Abi, publicClient, USDC } from "@/lib/chain";
import { POOLS } from "@/lib/pools";
import { STOCKS } from "@/lib/stocks";

// A sale the wallet signs itself: approve Aerodrome's swap router for the shares, then swap them for USDC back to the
// same wallet. This route only prices it: it rehearses both calls from the wallet on Base's live state and sets the
// least USDC to accept. Nest never holds the shares or the USDC, and nothing is sent or saved here.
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

// ponytail: one process, so the cap lives in memory; it protects the RPC the operator shares.
let minute = 0, used = 0;

export async function POST(req: Request) {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) { minute = now; used = 0; }
  if (++used > 30) return fail("Too many requests. Try again in a minute.", 429);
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
  // Nest pays the network fee when its paymaster is set (/api/paymaster). Otherwise the wallet pays, and one with too
  // little ETH is refused before anything is sent: twice the two calls plus a smart-wallet allowance, at twice today's gas price.
  const sponsored = !!process.env.PAYMASTER_URL;
  const [eth, gasPrice] = await Promise.all([publicClient.getBalance({ address: account }), publicClient.getGasPrice()]);
  const gas = block.calls.reduce((n, c) => n + BigInt(c.gasUsed), 0n) + 150_000n;
  if (!sponsored && eth < gas * gasPrice * 4n) return fail("Your wallet has no ETH on Base for the network fee, so it can't send a sale. Send it a little ETH on Base (a few cents' worth covers several sales), then try again.", 409);
  const quoted = decodeFunctionResult({ abi, functionName: "exactInputSingle", data: sold.returnData });
  const near = (quoted * 99n) / 100n; // 1% under the trial fill, never under the Chainlink floor
  const min = near > floor ? near : floor;
  return NextResponse.json({ units: Number(units) / 1e8, quoted: Number(quoted) / 1e6, min: Number(min) / 1e6, stale: band === STALE_BAND, sponsored, calls: [approve, swap(min)] });
}
