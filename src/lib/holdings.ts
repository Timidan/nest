import { parseAbi, type Hex } from "viem";
import { erc20Abi, publicClient } from "./chain.ts";
import { POOLS } from "./pools.ts";
import { STOCKS } from "./stocks.ts";

const slot0Abi = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, bool)"]);

/**
 * Each stock's balance in an account (token units) and its value at the pool price (USD), in one call to Base.
 * A read Base did not answer throws: a missing answer must never look like an empty wallet, to the app or the operator.
 */
export async function holdingsOf(address: Hex, tickers: string[]): Promise<{ ticker: string; units: number; now?: number }[]> {
  const reads = await publicClient.multicall({
    allowFailure: true,
    contracts: tickers.flatMap((t) => [
      { address: STOCKS.find((s) => s.ticker === t)!.token, abi: erc20Abi, functionName: "balanceOf", args: [address] },
      { address: POOLS[t].pool, abi: slot0Abi, functionName: "slot0" },
    ]),
  });
  if (reads.some((r) => r.status !== "success")) throw new Error("Base did not answer a balance or price read.");
  return tickers.flatMap((t, i) => {
    const bal = reads[2 * i], s0 = reads[2 * i + 1];
    if (!(bal.result as bigint)) return [];
    const units = Number(bal.result as bigint) / 1e8;
    const p = (Number((s0.result as unknown as readonly [bigint])[0]) / 2 ** 96) ** 2; // token1 per token0, raw
    return [{ ticker: t, units, now: units * (POOLS[t].usdcIsToken0 ? 1 / p : p) * 100 }];
  });
}
