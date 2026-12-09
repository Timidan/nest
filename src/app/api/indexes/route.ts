import { NextResponse } from "next/server";
import { history } from "@/lib/chart";
import { INDEXES } from "@/lib/indexes";

// Each index's return at the pool price, worked out here once for every visitor: every member measured over the same
// span, from the latest date all of them have prices for to the latest price. null where a member has no history.
export const dynamic = "force-dynamic";
type Answer = { at: number; rows: { id: string; r: number | null; days: number }[] };
let last: Answer | null = null;
let running: Promise<Answer> | null = null;

async function compute(): Promise<Answer> {
  const hist: Record<string, [number, number][] | null> = {};
  for (const t of [...new Set(INDEXES.flatMap((i) => i.members))]) hist[t] = await history(t, "1m").catch(() => null); // one at a time: GeckoTerminal refuses bursts
  const rows = INDEXES.map((i) => {
    const series = i.members.map((m) => hist[m]);
    if (!series.every((x) => x?.length)) return { id: i.id, r: null, days: 0 };
    const start = Math.max(...series.map((x) => x![0][0]));
    const rs = series.map((x) => { const p0 = x!.find((p) => p[0] >= start)!; return x!.at(-1)![1] / p0[1] - 1; });
    return { id: i.id, r: rs.reduce((a, b) => a + b, 0) / rs.length, days: Math.round((Math.min(...series.map((x) => x!.at(-1)![0])) - start) / 86_400_000) };
  });
  // A missing history (GeckoTerminal refused a burst) is tried again after a minute, not ten.
  return (last = { at: rows.some((r) => r.r === null) ? Date.now() - 540_000 : Date.now(), rows });
}

export async function GET() {
  if (!last || Date.now() - last.at > 600_000) {
    running ??= compute().finally(() => { running = null; });
    if (!last) await running; // the first visitor waits; later ones get the last answer while it refreshes
  }
  return NextResponse.json({ indexes: last!.rows });
}
