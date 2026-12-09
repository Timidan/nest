import { NextResponse } from "next/server";
import { history, RANGES, type Range } from "@/lib/chart";

// One stock's price history for the stock sheet (src/lib/chart.ts).
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const ticker = q.get("ticker") ?? "", range = (q.get("range") ?? "1d") as Range;
  if (!RANGES[range]) return NextResponse.json({ error: "Unknown stock or range." }, { status: 400 });
  try {
    return NextResponse.json({ points: await history(ticker, range) });
  } catch (e) {
    const unknown = (e as Error).message === "Unknown stock or range.";
    return NextResponse.json({ error: unknown ? "Unknown stock or range." : "Price history is unavailable right now." }, { status: unknown ? 400 : 502 });
  }
}
