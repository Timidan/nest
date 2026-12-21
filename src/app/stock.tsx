"use client";

// One stock, opened from Your stocks: its price on the Aerodrome pool Nest buys on, over a day, a week or a month, and
// the user's own position. Hovering the chart (or dragging on a phone) shows the price at that moment.
import { useEffect, useRef, useState } from "react";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { Said, toast, walletError } from "./ui";
import { Hint, Logo, Seg } from "./design/directions/shared";
import { LiveSheet, pill } from "./design/directions/parts";
import d from "./design/directions/d4.module.css";
import sh from "./design/directions/shared.module.css";
import a from "./app-parts.module.css";
import { BASESCAN } from "@/lib/chain";
import { STOCKS } from "@/lib/stocks";

type Range = "1d" | "1w" | "1m";
const RANGES: [Range, string][] = [["1d", "1D"], ["1w", "1W"], ["1m", "1M"]];
const SINCE: Record<Range, string> = { "1d": "in 24 hours", "1w": "in 7 days", "1m": "in 30 days" };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const pct = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(2)}%`;
const when = (t: number, r: Range) => new Date(t).toLocaleString("en-US", r === "1d" ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric" });

export type Position = { ticker: string; units: number; paid?: number | null; bought?: number; now?: number | null }; // paid: the cost of `bought`, the units Nest bought
export type Market = { ticker: string; price: number | null; ref: number | null };
/** A sell order for the wallet to sign (from /api/sell), and the signed result /api/sell/order takes. */
export type Order = { spender: string; token: string; allowance: string; start: number; end: number; salt: string; extraData: string };
/** Selling from the signed-in wallet: `sign` asks the wallet to sign the order, which costs nothing. */
export type Sell = { account: string; sign: (order: Order) => Promise<unknown>; onSold: () => void };
type Quote = { units: number; quoted: number; min: number; stale: boolean; order: Order };

export function StockSheet({ position, market, onClose, sell }: { position: Position | null; market?: Market; onClose: () => void; sell?: Sell }) {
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
  const worth = p?.paid && p.bought && p.now ? (p.now * p.bought) / p.units : undefined; // what Nest's own buys are worth now
  return (
    <LiveSheet open={!!p} onClose={onClose} title={t ? stock?.name ?? t : ""} foot={p && t && sell ? <SellBox key={t} ticker={t} sell={sell} onDone={onClose} /> : undefined}>
      {p && t && (
        <>
          <div className={a.quote}>
            <Logo t={t} size={44} />
            <p className={a.price}>{price ? usd(price) : "-"}</p>
            <p className={`${a.change} ${change === null ? "" : change >= 0 ? a.up : a.down}`}>
              {change === null ? " " : `${pct(change)} ${shown ? `since ${when(points![0][0], range)}, at ${when(shown[0], range)}` : SINCE[range]}`}
            </p>
          </div>
          <Seg className={a.range} label="Chart range" value={range} onChange={setRange} options={RANGES} />
          {points ? <PriceChart points={points} at={at} onAt={setAt} label={`${t}c price ${SINCE[range]}: ${change === null ? "" : pct(change)}`} />
            : failed ? <div className={a.chartEmpty}>Price history is unavailable right now.</div> : <div className={a.chartWait} role="img" aria-label="Loading the price chart" />}
          <dl className={a.facts}>
            <div><dt>Tokens</dt><dd>{p.units.toFixed(5)} {t}c</dd></div>
            <div><dt>Now</dt><dd>{p.now ? usd(p.now) : "-"}</dd></div>
            {p.paid && p.bought && p.bought < p.units ? ( // some tokens came from elsewhere: only Nest's own buys have a known cost
              <div><dt><Hint label={`The ${p.bought.toFixed(5)} ${t}c Nest bought: what it paid, and what they are worth now. Tokens from elsewhere have no known cost.`}>Nest’s buys</Hint></dt><dd>{usd(p.paid)} → {worth ? usd(worth) : "-"}</dd></div>
            ) : <div><dt>Paid</dt><dd>{p.paid ? usd(p.paid) : "-"}</dd></div>}
            <div><dt>Change</dt><dd className={worth ? (worth >= p.paid! ? a.up : a.down) : undefined}>{worth ? pct(worth / p.paid! - 1) : "-"}</dd></div>
            {market?.ref ? <div><dt><Hint label="Each buy and sale is held to the Chainlink price.">Chainlink price</Hint></dt><dd>{usd(market.ref)}</dd></div> : null}
          </dl>
          {stock && <a className={d.sheetLink} href={`${BASESCAN}/token/${stock.token}`} target="_blank" rel="noreferrer">View {t}c on Basescan<ArrowSquareOut size={14} aria-hidden /></a>}
        </>
      )}
    </LiveSheet>
  );
}

/** Sell some or all of one stock for USDC, signed by the user's own wallet; Nest only prices it (/api/sell). */
function SellBox({ ticker, sell, onDone }: { ticker: string; sell: Sell; onDone: () => void }) {
  const [share, setShare] = useState<25 | 50 | 100 | null>(null);
  const [quote, setQuote] = useState<Quote | string | null>(null); // a string is why it can't be sold now
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!share) return;
    let live = true;
    setQuote(null);
    fetch("/api/sell", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: sell.account, ticker, share }) })
      .then(async (r) => { const j = await r.json(); if (live) setQuote(r.ok ? j : j.error ?? "Unable to price this sale. Try again."); })
      .catch(() => live && setQuote("Unable to price this sale. Try again."));
    return () => { live = false; };
  }, [share, ticker, sell.account]);
  const q = typeof quote === "object" ? quote : null;
  const go = async () => {
    if (!q) return;
    setBusy(true);
    try {
      const signed = await sell.sign(q.order);
      const res = await fetch("/api/sell/order", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(signed) });
      const { hash, error } = await res.json();
      if (!res.ok) throw new Said(error ?? "Unable to send the order. Try again.");
      // Nest's operator carries the order out in one transaction on Base, usually within half a minute.
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        const s = await fetch(`/api/sell/order?hash=${hash}`).then((r) => r.json()).catch(() => null);
        if (s?.status === "done") { toast(`Sold ${q.units.toFixed(5)} ${ticker}c for ${usd(s.proceeds ?? q.quoted)}. The USDC is in your wallet.`); sell.onSold(); onDone(); return; }
        if (s?.status === "failed" || s?.status === "skipped") throw new Said(s.reason ?? "Nothing was sold.");
      }
      throw new Said("The sale is still on its way. It shows in your wallet once Base confirms it.");
    } catch (e) { toast(walletError(e)); } finally { setBusy(false); }
  };
  return (
    <section className={a.sell} aria-labelledby="sell-title">
      <header><h3 id="sell-title">Sell for USDC</h3><small className={a.note}>At least $0.50 a sale. Nest pays the network fee.</small></header>
      <div className={`${sh.seg} ${a.range}`} role="group" aria-label="How much to sell">
        {([[25, "25%"], [50, "Half"], [100, "All"]] as const).map(([n, label]) => <button key={n} type="button" aria-pressed={share === n} onClick={() => setShare(n)} disabled={busy}>{label}</button>)}
      </div>
      {share && (typeof quote === "string" ? <p className={a.error} role="alert">{quote}</p>
        : <p className={a.said} aria-live="polite">{q ? <>About <b>{usd(q.quoted)}</b> for {q.units.toFixed(5)} {ticker}c. If the pool pays under {usd(q.min)}, the sale is undone.{q.stale ? " Markets are closed, so the Chainlink price may be old." : ""}</> : "Pricing on Base…"}</p>)}
      {share && typeof quote !== "string" && <button type="button" className={`${pill.main} ${a.main} ${a.wide}`} onClick={go} disabled={!q || busy}>{busy ? "Selling…" : `Sell ${share === 100 ? "all" : `${share}%`} for USDC`}</button>}
    </section>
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
    <div className={a.chart} onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => onAt(null)}>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <line x1={0} x2={W} y1={base} y2={base} stroke="var(--line2)" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <path d={d} fill="none" stroke={up ? "var(--inv)" : "var(--loss)"} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <span className={a.chartHi} aria-hidden>{money(hi)}</span>
      <span className={a.chartLo} aria-hidden>{money(lo)}</span>
      {at !== null && (
        <>
          <span className={a.chartRule} style={{ left: `${(x(at) / W) * 100}%` }} aria-hidden />
          <span className={a.chartMark} style={{ left: `${(x(at) / W) * 100}%`, top: `${(y(points[at][1]) / H) * 100}%` }} aria-hidden />
        </>
      )}
    </div>
  );
}
