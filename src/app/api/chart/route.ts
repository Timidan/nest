import { NextResponse } from "next/server";
import { POOLS } from "@/lib/pools";

// A stock token's price history on the Aerodrome pool Nest buys it on, from GeckoTerminal's public pool data (closing
// prices). Display only: no buy is ever priced from this. Cached per stock and range (1 to 10 minutes), so the page's
// visitors share one request (GeckoTerminal allows about 30 a minute).
export const dynamic = "force-dynamic";
const RANGES = { "1d": ["minute", 15, 96], "1w": ["hour", 1, 168], "1m": ["hour", 4, 180] } as const;
const FRESH = { "1d": 60_000, "1w": 300_000, "1m": 600_000 }; // a longer range changes slowly: the landing's indexes ask for 11 stocks at once
const cache = new Map<string, { at: number; points: [number, number][] }>();

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const ticker = q.get("ticker") ?? "", range = (q.get("range") ?? "1d") as keyof typeof RANGES;
  const pool = POOLS[ticker]?.pool;
  if (!pool || !RANGES[range]) return NextResponse.json({ error: "Unknown stock or range." }, { status: 400 });
  const key = `${ticker}:${range}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH[range]) return NextResponse.json({ points: hit.points });
  const [frame, aggregate, limit] = RANGES[range];
  try {
    const url = `https://api.geckoterminal.com/api/v2/networks/base/pools/${pool}/ohlcv/${frame}?aggregate=${aggregate}&limit=${limit}&currency=usd&token=base`;
    const get = () => fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
    let r = await get();
    if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 2_500)); r = await get(); } // rate limited: once more
    if (!r.ok) throw new Error();
    const list = ((await r.json()) as { data: { attributes: { ohlcv_list: number[][] } } }).data.attributes.ohlcv_list;
    const points = list.map((c) => [c[0] * 1000, c[4]] as [number, number]).reverse(); // oldest first; close price
    cache.set(key, { at: Date.now(), points });
    return NextResponse.json({ points });
  } catch {
    return hit ? NextResponse.json({ points: hit.points }) : NextResponse.json({ error: "Price history is unavailable right now." }, { status: 502 });
  }
}
