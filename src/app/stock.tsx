"use client";

// One stock, opened from Your stocks: its price on the Aerodrome pool Nest buys on, over a day, a week or a month, and
// the user's own position. Hovering the chart (or dragging on a phone) shows the price at that moment.
import { useEffect, useRef, useState } from "react";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { Sheet, Skeleton, TokenIcon } from "./ui";
import { BASESCAN } from "@/lib/chain";
import { STOCKS } from "@/lib/stocks";

type Range = "1d" | "1w" | "1m";
const RANGES: [Range, string][] = [["1d", "1D"], ["1w", "1W"], ["1m", "1M"]];
const SINCE: Record<Range, string> = { "1d": "in 24 hours", "1w": "in 7 days", "1m": "in 30 days" };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(2)}%`;
const when = (t: number, r: Range) => new Date(t).toLocaleString("en-US", r === "1d" ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric" });

export type Position = { ticker: string; units: number; paid?: number | null; now?: number | null };
export type Market = { ticker: string; price: number | null; ref: number | null };

export function StockSheet({ position, market, onClose }: { position: Position | null; market?: Market; onClose: () => void }) {
  const [range, setRange] = useState<Range>("1d");
  const [points, setPoints] = useState<[number, number][] | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState<number | null>(null); // the hovered point
  const t = position?.ticker;
  useEffect(() => {
    if (!t) return;
    setPoints(null); setFailed(false); setAt(null);
    fetch(`/api/chart?ticker=${t}&range=${range}`).then((r) => r.json()).then((j) => (j.points?.length ? setPoints(j.points) : setFailed(true))).catch(() => setFailed(true));
  }, [t, range]);

  const stock = STOCKS.find((s) => s.ticker === t);
  const first = points?.[0]?.[1], last = points?.at(-1)?.[1];
  const shown = at !== null && points ? points[at] : null;
  const price = shown?.[1] ?? market?.price ?? last;
  const change = first && price ? price / first - 1 : null;
  const p = position;
  return (
    <Sheet open={!!p} onOpenChange={(o) => !o && onClose()} title={t ? <span className="with-token"><TokenIcon ticker={t} size={22} />{stock?.name ?? t}</span> : ""}>
      {p && t && (
        <>
          <div className="stock-head">
            <span className="t-stat-hero">{price ? usd(price) : "-"}</span>
            <span className="t-body-sm" style={{ color: change === null ? undefined : change >= 0 ? "var(--success)" : "var(--error)" }}>
              {change === null ? " " : `${pct(change)} ${shown ? `since ${when(points![0][0], range)}, at ${when(shown[0], range)}` : SINCE[range]}`}
            </span>
          </div>
          <div className="track" role="group" aria-label="Chart range">
            {RANGES.map(([r, label]) => <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>{label}</button>)}
          </div>
          {points ? <PriceChart points={points} at={at} onAt={setAt} label={`${t}c price ${SINCE[range]}: ${change === null ? "" : pct(change)}`} />
            : failed ? <div className="chart chart-empty t-body-sm muted">Price history is unavailable right now.</div> : <div className="chart chart-loading" aria-label="Loading the price chart"><Skeleton h={180} /></div>}
          <dl className="facts-grid">
            <div><dt>Tokens</dt><dd>{p.units.toFixed(5)} {t}c</dd></div>
            <div><dt>Paid</dt><dd>{p.paid ? usd(p.paid) : "-"}</dd></div>
            <div><dt>Now</dt><dd>{p.now ? usd(p.now) : "-"}</dd></div>
            <div><dt>Change</dt><dd>{p.paid && p.now ? pct(p.now / p.paid - 1) : "-"}</dd></div>
            {market?.ref ? <div><dt>Chainlink price</dt><dd>{usd(market.ref)}</dd></div> : null}
          </dl>
          {stock && <a className="link" href={`${BASESCAN}/token/${stock.token}`} target="_blank" rel="noreferrer">View {t}c on Basescan<ArrowSquareOut className="icon" size={14} aria-hidden /></a>}
        </>
      )}
    </Sheet>
  );
}

/** A line of closing prices. The pointer picks the nearest point: a vertical rule and a marker show where it is. */
function PriceChart({ points, at, onAt, label }: { points: [number, number][]; at: number | null; onAt: (i: number | null) => void; label: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const W = 600, H = 180, pad = 8;
  const ys = points.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const x = (i: number) => (i / Math.max(points.length - 1, 1)) * W;
  const y = (v: number) => pad + (1 - (v - lo) / span) * (H - 2 * pad);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p[1]).toFixed(1)}`).join("");
  const up = points.at(-1)![1] >= points[0][1], base = y(points[0][1]);
  const money = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const pick = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    onAt(Math.round(Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * (points.length - 1)));
  };
  return (
    <div className="chart" onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => onAt(null)}>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <line x1={0} x2={W} y1={base} y2={base} stroke="var(--border-vis)" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <path d={d} fill="none" stroke={up ? "var(--success)" : "var(--error)"} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <span className="chart-hi t-meta" aria-hidden>{money(hi)}</span>
      <span className="chart-lo t-meta" aria-hidden>{money(lo)}</span>
      {at !== null && (
        <>
          <span className="chart-rule" style={{ left: `${(x(at) / W) * 100}%` }} aria-hidden />
          <span className="chart-mark" style={{ left: `${(x(at) / W) * 100}%`, top: `${(y(points[at][1]) / H) * 100}%` }} aria-hidden />
        </>
      )}
    </div>
  );
}
