import { NextResponse } from "next/server";
import { parseAbi } from "viem";
import { POOL, publicClient, ROUTER } from "@/lib/chain";
import { getDb } from "@/lib/db";
import { POOLS } from "@/lib/pools";
import { PICKABLE } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";

// What the landing page shows live: each buyable stock's pool price and Chainlink price, and the proof numbers.
// Prices are read from Base and kept for 30 seconds, so a busy page costs one multicall per half minute.
export const dynamic = "force-dynamic";

const slot0Abi = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, bool)"]);
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)", "function decimals() view returns (uint8)"]);
type Price = { ticker: string; name: string; price: number | null; ref: number | null; refAt: number | null };
let cache: { at: number; prices: Price[] } | undefined;
let settle: { at: number; seconds: number } | undefined;
/** How long Base currently takes to settle a block: the time between its newest block and its safe one. */
async function settleSeconds(): Promise<number | null> {
  if (settle && Date.now() - settle.at < 60_000) return settle.seconds;
  const [latest, safe] = await Promise.all([publicClient.getBlock(), publicClient.getBlock({ blockTag: "safe" })]);
  settle = { at: Date.now(), seconds: Number(latest.timestamp - safe.timestamp) };
  head = { block: Number(latest.number), at: Date.now() };
  return settle.seconds;
}
// Base's newest block when last read, and when: the landing page counts on from it, one block every 0.2 s.
let head: { block: number; at: number } | null = null;

async function prices(): Promise<Price[]> {
  if (cache && Date.now() - cache.at < 30_000) return cache.prices;
  const stocks = PICKABLE.map((t) => STOCKS.find((s) => s.ticker === t)!);
  const reads = await publicClient.multicall({
    allowFailure: true,
    contracts: stocks.flatMap((s) => [
      { address: POOLS[s.ticker].pool, abi: slot0Abi, functionName: "slot0" },
      { address: s.navFeed!, abi: feedAbi, functionName: "latestRoundData" },
      { address: s.navFeed!, abi: feedAbi, functionName: "decimals" },
    ]),
  });
  const out = stocks.map((s, i) => {
    const s0 = reads[3 * i], round = reads[3 * i + 1], dec = reads[3 * i + 2];
    let price: number | null = null, ref: number | null = null, refAt: number | null = null;
    if (s0.status === "success") {
      const p = (Number((s0.result as unknown as readonly [bigint])[0]) / 2 ** 96) ** 2; // token1 per token0, raw units
      price = (POOLS[s.ticker].usdcIsToken0 ? 1 / p : p) * 100; // USDC has 6 decimals, stock tokens 8
    }
    if (round.status === "success" && dec.status === "success") {
      const r = round.result as unknown as readonly [bigint, bigint, bigint, bigint, bigint];
      ref = Number(r[1]) / 10 ** Number(dec.result);
      refAt = Number(r[3]) * 1000;
    }
    return { ticker: s.ticker, name: s.name, price, ref, refAt };
  });
  cache = { at: Date.now(), prices: out };
  return out;
}

export async function GET(req: Request) {
  const db = getDb();
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const proof = {
    // Everything through Nest's router, the team's own wallets included (builder, 8 Dec); the latest-buys table still marks team rows.
    accounts: n("SELECT COUNT(*) AS n FROM accounts"),
    gifts: n("SELECT COUNT(*) AS n FROM gift_boxes WHERE status = 'sent'"), // payments that were Nest's sign-up gifts, said apart
    payments: n("SELECT COUNT(*) AS n FROM deposits"),
    buys: n("SELECT COUNT(*) AS n FROM investments WHERE status = 'confirmed'"),
    invested: n("SELECT COALESCE(SUM(usdc_in), 0) AS n FROM investments WHERE status = 'confirmed'") / 1e6,
  };
  // The latest buys, every one with its Basescan transaction; our own accounts are marked, never counted above.
  const recent = (db.prepare(`SELECT i.account, i.usdc_in, i.tx_hash, i.delivered, COALESCE(i.mined_at, i.updated_at) AS at, a.team FROM investments i
    JOIN accounts a ON a.address = i.account WHERE i.status = 'confirmed' ORDER BY at DESC LIMIT 10`).all() as { account: string; usdc_in: number; tx_hash: string; delivered: string | null; at: number; team: number }[])
    .map((r) => ({
      at: r.at, account: `${r.account.slice(0, 6)}…${r.account.slice(-4)}`, team: !!r.team, paid: r.usdc_in / 1e6, tx: r.tx_hash,
      bought: (JSON.parse(r.delivered ?? "[]") as { stock: string; stockOut: string }[]).map((d) => ({ ticker: STOCKS.find((s) => s.token.toLowerCase() === d.stock.toLowerCase())?.ticker ?? "?", tokens: Number(d.stockOut) / 1e8 })),
    }));
  // Private links are offered only while the payout worker is running: it last finished a look at the pool recently.
  const tick = Number((db.prepare("SELECT value FROM state WHERE key = 'payout_tick'").get() as { value: string } | undefined)?.value ?? 0);
  const privatePay = !!POOL && tick > Date.now() - 600_000;
  const us = req.headers.get(process.env.COUNTRY_HEADER ?? "cf-ipcountry")?.toUpperCase() === "US";
  return NextResponse.json({ prices: await prices().catch(() => cache?.prices ?? []), proof, recent, router: ROUTER ?? null, privatePay, us, settleSeconds: await settleSeconds().catch(() => settle?.seconds ?? null), head });
}
