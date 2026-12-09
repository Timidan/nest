"use client";

// The landing page's own parts: the live price tape, usage on Base, how it works and what the contract guarantees.
import { useEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, ArrowSquareOut, EyeSlash, Fingerprint, Key, Pause, Play, Prohibit, Scales, ShieldCheck, Target, Wallet } from "@phosphor-icons/react";
import { BankrCard, Logos, short, TimeAgo } from "./account";
import { Money, Skeleton, Tip, TokenIcon } from "./ui";
import { BASESCAN } from "@/lib/chain";
import { INDEXES } from "@/lib/indexes";

export type Pulse = {
  prices: { ticker: string; name: string; price: number | null; ref: number | null; refAt: number | null }[];
  proof: { accounts: number; payments: number; buys: number; invested: number; gifts?: number };
  recent?: { at: number; account: string; team: boolean; paid: number; tx: string; bought: { ticker: string; tokens: number }[] }[];
  router: string | null;
  us?: boolean; // the host says this visitor is in the US, where Nest is not offered
  settleSeconds?: number | null; // how far behind Base's safe block is running, measured now
  head?: { block: number; at: number } | null; // Base's newest block when the server last read it (ms)
  privatePay?: boolean; // the private pool is deployed and its payout worker is running
};
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/**
 * The hero's promises, alive: three at a time roll up, each showing itself happen. Base's block number ticks, a price
 * comes from Aerodrome's pool, a pay link's address scrambles shut, the weekly limit fills, the rule switches off, a
 * Telegram alert carries the latest real buy, a Bankr request types out. With reduced motion, every row at once.
 * On a phone the same list turns sideways (globals.css): one promise a card, stories-style, a segment of progress
 * filling for each, and a swipe moves on or back.
 */
type Head = { block: number; at: number } | null | undefined;
function useNow(on: boolean, every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t); }, [on, every]);
  return now;
}
function BlockTick({ head, on }: { head: Head; on: boolean }) {
  const now = useNow(on);
  if (!head) return <span className="lp-chip">mainnet</span>;
  return <span className="lp-chip lp-num">block {(head.block + Math.max(0, Math.floor((now - head.at) / 200))).toLocaleString("en-US")}</span>;
}
function PriceTick({ prices, turn }: { prices: Pulse["prices"]; turn: number }) {
  const live = prices.filter((p) => p.price);
  if (!live.length) return null;
  const p = live[turn % live.length];
  return <span className="lp-chip lp-num lp-in" key={turn}><TokenIcon ticker={p.ticker} size={16} />{p.ticker} {usd(p.price!)}</span>;
}
const ADDRESS = "0x4f3a9c21d0b7e8a6f15e92c4b7d3a1e0c21d";
function Scramble({ on }: { on: boolean }) {
  const [text, setText] = useState(`${ADDRESS.slice(0, 6)}  ••••••  ${ADDRESS.slice(-4)}`);
  useEffect(() => {
    if (!on) return;
    const hex = "0123456789abcdef", start = Date.now();
    const t = setInterval(() => {
      const done = Date.now() - start > 700;
      setText(done ? `${ADDRESS.slice(0, 6)}  ••••••  ${ADDRESS.slice(-4)}` : ADDRESS.slice(0, 2) + Array.from({ length: 16 }, () => hex[Math.floor(Math.random() * 16)]).join(""));
      if (done) clearInterval(t);
    }, 50);
    return () => clearInterval(t);
  }, [on]);
  return <span className="lp-chip lp-num">{text}</span>;
}
function Typed({ text, on }: { text: string; on: boolean }) {
  const [n, setN] = useState(text.length);
  useEffect(() => {
    if (!on) return;
    setN(0);
    const t = setInterval(() => setN((x) => (x >= text.length ? (clearInterval(t), x) : x + 1)), 45);
    return () => clearInterval(t);
  }, [on, text]);
  return <span className="lp-chip lp-bubble">{text.slice(0, n)}{n >= text.length ? <b className="lp-done"> · done</b> : <span className="lp-caret" />}</span>;
}

export function LiveProof({ pulse, privatePay }: { pulse: Pulse | null; privatePay?: boolean }) {
  const latest = pulse?.recent?.[0];
  const rows: { id: string; icon: React.ReactNode; text: string; live: (on: boolean, turn: number) => React.ReactNode }[] = [
    { id: "base", icon: <TokenIcon ticker="BASE" size={22} />, text: "Live on Base mainnet", live: (on) => <BlockTick head={pulse?.head} on={on} /> },
    { id: "aerodrome", icon: <TokenIcon ticker="AERODROME" size={22} />, text: "Swaps through Aerodrome", live: (_, turn) => <PriceTick prices={pulse?.prices ?? []} turn={turn} /> },
    ...(privatePay ? [{ id: "private", icon: <EyeSlash className="icon" size={22} aria-hidden />, text: "Pay links that hide your wallet", live: (on: boolean) => <Scramble on={on} /> }] : []),
    { id: "limit", icon: <Target className="icon" size={22} aria-hidden />, text: "One weekly limit, signed by you", live: () => <span className="lp-meter" aria-hidden><span /></span> },
    { id: "off", icon: <ArrowCounterClockwise className="icon" size={22} aria-hidden />, text: "Off any time, for free", live: () => <span className="lp-switch" aria-hidden><span /></span> },
    { id: "telegram", icon: <TokenIcon ticker="TELEGRAM" size={22} />, text: "Alerts on Telegram", live: () => <span className="lp-chip lp-bubble lp-in">{latest ? `Invested ${usd(latest.paid)}: ${latest.bought.map((b) => b.ticker).join(", ")}` : "Invested $50.00: NVDA"}</span> },
    { id: "bankr", icon: <TokenIcon ticker="BANKR" size={22} />, text: "Connect your Bankr agent", live: (on) => <Typed text="rebalance to my Nest" on={on} /> },
    { id: "keys", icon: <Key className="icon" size={22} aria-hidden />, text: "Your wallet, your keys", live: () => <span className="lp-chip"><Fingerprint size={16} aria-hidden />your passkey</span> },
  ];
  const n = rows.length, list = [...rows, ...rows.slice(0, 3)]; // the first three again, so the roll can wrap
  const [i, setI] = useState(0), [snap, setSnap] = useState(false), [still, setStill] = useState(false);
  const [beat, setBeat] = useState(0); // counts every move, so the progress segment restarts; a swipe also restarts the timer
  const [lead, setLead] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setStill(true);
    const t = setInterval(() => { setI((x) => x + 1); setBeat((b) => b + 1); }, 3600);
    return () => clearInterval(t);
  }, [lead]);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swipe = (e: React.TouchEvent) => {
    const from = touch.current; touch.current = null;
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y;
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) { // a tap: the left third goes back, the rest moves on
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), back = from.x - r.left < r.width / 3;
      setI((x) => (back ? Math.max(0, x - 1) : x + 1)); setBeat((b) => b + 1); setLead((l) => l + 1);
      return;
    }
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return; // a scroll, not a swipe
    setI((x) => (dx < 0 ? x + 1 : Math.max(0, x - 1))); setBeat((b) => b + 1); setLead((l) => l + 1);
  };
  useEffect(() => { // past the last row: jump back to the top copy without a visible move
    if (i < n) return;
    const t = setTimeout(() => { setSnap(true); setI(i - n); requestAnimationFrame(() => requestAnimationFrame(() => setSnap(false))); }, 650);
    return () => clearTimeout(t);
  }, [i, n]);
  if (still) return <ul className="lp lp-still">{rows.map((r) => <li key={r.id} className="lp-row" data-on>{r.icon}<span>{r.text}</span>{r.live(true, 0)}</li>)}</ul>;
  return (
    <div className="lp" onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })} onTouchEnd={swipe}>
      <ul className="sr-only">{rows.map((r) => <li key={r.id}>{r.text}</li>)}</ul>
      <div className="lp-seg" aria-hidden>{rows.map((r, k) => <span key={k === i % n ? `${k}-${beat}` : k} data-done={k < i % n || undefined} data-now={k === i % n || undefined} />)}</div>
      <ul aria-hidden className="lp-roll" data-snap={snap || undefined} style={{ "--i": i } as React.CSSProperties}>
        {list.map((r, k) => {
          const on = k >= i && k < i + 3;
          return <li key={k} className="lp-row" data-on={on || undefined} data-now={k === i || undefined}>{r.icon}<span>{r.text}</span>{r.live(on, Math.floor((i + k) / n))}</li>;
        })}
      </ul>
    </div>
  );
}

/** Live prices of the stocks Nest can buy, read from their pools on Base. Moves slowly; pauses on hover, focus or the button. */
export function PriceTape({ prices }: { prices: Pulse["prices"] }) {
  const [paused, setPaused] = useState(false);
  const items = prices.filter((p) => p.price);
  if (!items.length) return <div className="tape-band" aria-hidden><div className="tape-skel">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} w={96} h={18} />)}</div></div>;
  const row = (hidden: boolean) => (
    <ul className="tape-run" aria-hidden={hidden || undefined}>
      {items.map((p) => (
        <li key={p.ticker}>
          <Tip label={<><strong>{p.name}</strong>{p.ref ? <span className="t-data"> Chainlink {usd(p.ref)}</span> : null}</>}>
            <span className="tape-item">
              <TokenIcon ticker={p.ticker} size={22} />
              <span className="tape-ticker" aria-hidden>{p.ticker}</span>
              <span className="sr-only">{p.name}</span>
              <span className="t-data">{usd(p.price!)}</span>
            </span>
          </Tip>
        </li>
      ))}
    </ul>
  );
  return (
    <section className="tape-band" aria-label="Live stock prices on Base" data-paused={paused || undefined}>
      <div className="tape-scroll">{row(false)}{row(true)}</div>
      <button className="icon-btn tape-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the price tape" : "Pause the price tape"}>
        {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
      </button>
    </section>
  );
}

/** Nest's indexes: equal-weight baskets, each with its return at the pool price over up to 30 days, and one tap to follow it. */
export function Indexes() {
  const [rows, setRows] = useState<Record<string, { r: number | null; days: number }> | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/indexes").then((r) => r.json()).then((j: { indexes?: { id: string; r: number | null; days: number }[] }) => {
      if (live) setRows(Object.fromEntries((j.indexes ?? []).map((x) => [x.id, x])));
    }).catch(() => live && setRows({}));
    return () => { live = false; };
  }, []);
  const bankr = process.env.NEXT_PUBLIC_BANKR_SKILL_URL; // shown once the skill is published
  // Follow: with a wallet this browser knows, the app opens its rule sheet filled with the index. Without one, the rule
  // card on this page takes the index in place (no reload), comes into view and says what to do next. The link itself
  // stays for opening in a new tab.
  const follow = (e: React.MouseEvent, name: string, query: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (localStorage.getItem("nest.account")) return location.assign(`/app${query}`);
    history.replaceState(null, "", `/${query}#rule`);
    dispatchEvent(new CustomEvent("nest:basket", { detail: name }));
    document.getElementById("rule")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };
  return (
    <section className="section" id="indexes" aria-labelledby="indexes-title">
      <h2 className="t-section" id="indexes-title">Indexes</h2>
      <ul className="index-list">
        {INDEXES.map((i) => {
          // Every member over the same span (src/app/api/indexes): a newer token shortens it.
          const { r = null, days = 0 } = rows?.[i.id] ?? {};
          return (
            <li key={i.id}>
              <div className="index-name">
                <h3 className="t-title">{i.name}</h3>
                <span className="logo-row">{i.members.map((m) => <TokenIcon key={m} ticker={m} size={22} />)}</span>
              </div>
              <span className="t-data" style={{ color: r === null ? undefined : r >= 0 ? "var(--success)" : "var(--error)" }}>
                {rows === null ? <Skeleton w={96} h={18} /> : r === null ? <span className="t-meta">No price history yet</span> : <>{`${r >= 0 ? "+" : "−"}${Math.abs(r * 100).toFixed(1)}%`}
                  <Tip label={days < 30 ? "Measured from the first day every stock in it has a price: a newer token shortens the span." : "Measured at the pool price over the last 30 days."}><span className="t-meta index-days" tabIndex={0}> {days} days</span></Tip></>}
              </span>
              <a className="btn btn-secondary btn-s" href={`/?basket=${i.members.map((m) => `${m}:5`).join(",")}#rule`}
                onClick={(e) => follow(e, i.name, `?basket=${i.members.map((m) => `${m}:5`).join(",")}`)}>Follow</a>
            </li>
          );
        })}
      </ul>
      <div className="bankr"><BankrCard skillUrl={bankr} /></div>
    </section>
  );
}

/** Three steps, in words. Nothing here is illustrated with made-up figures. */
export function HowItWorks({ privatePay }: { privatePay?: boolean }) {
  return (
    <section className="section" id="how" aria-labelledby="how-title">
      <h2 className="t-section" id="how-title">How it works</h2>
      <ol className="how">
        <li>
          <span className="how-n t-data">1</span>
          <h3 className="t-title">Sign once</h3>
          <p className="t-body-sm">Split, stocks, weekly limit</p>
        </li>
        <li>
          <span className="how-n t-data">2</span>
          <h3 className="t-title">Get paid</h3>
          <p className="t-body-sm">{privatePay ? "USDC on Base, public or private" : "USDC on Base"}</p>
        </li>
        <li>
          <span className="how-n t-data">3</span>
          <h3 className="t-title">It invests itself</h3>
          <p className="t-body-sm">Usually within a minute</p>
        </li>
      </ol>
    </section>
  );
}

/** What the contract makes impossible, even for us. */
export function Guarantees({ router }: { router: string | null }) {
  const rows = [
    [Wallet, "Send your stock anywhere else", "Only to the wallet that signed"],
    [Prohibit, "Buy a stock you did not pick", "Your picks are signed"],
    [Scales, "Overpay", "At most 3.1% over Chainlink, 8.7% on a stale price"],
    [ShieldCheck, "Go over your weekly limit", "Enforced by Coinbase"],
  ] as const;
  return (
    <section className="section" id="safety" aria-labelledby="safety-title">
      <div className="section-head">
        <h2 className="t-section" id="safety-title">What Nest cannot do</h2>
        {router && (
          <a className="link" href={`${BASESCAN}/address/${router}#code`} target="_blank" rel="noopener noreferrer">
            Read the contract {short(router)} <ArrowSquareOut className="icon" size={16} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </div>
      <ul className="cannot">
        {rows.map(([Icon, title, text]) => (
          <li key={title}>
            <Icon className="icon" size={24} aria-hidden />
            <div><h3 className="t-title">{title}</h3><p className="t-body-sm">{text}</p></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Usage on Base, live: everything through Nest's router (the team's own wallets included, marked in the table), and the latest buys, each
 * with its transaction on Basescan. */
export function Usage({ pulse }: { pulse: Pulse | null }) {
  if (!pulse) return <section className="section" id="usage" aria-label="Usage"><Skeleton h={44} /><Skeleton h={160} /></section>;
  if (!pulse.router) return null;
  const cells: [string, number, boolean][] = [["Accounts", pulse.proof.accounts, false], ["Payments landed", pulse.proof.payments, false], ["Stock buys", pulse.proof.buys, false], ["Invested", pulse.proof.invested, true]];
  const big = pulse.proof.invested >= 500; // a wall of figures only once the figures carry it
  const recent = pulse.recent ?? [];
  return (
    <section className="section" id="usage" aria-label="Usage">
      {big ? (
        <div className="stats">
          {cells.map(([label, value, money]) => (
            <div key={label}><span className="t-label">{label}</span><span className="t-stat"><Money value={value} currency={money} digits={money ? 2 : 0} /></span></div>
          ))}
        </div>
      ) : (
        <div className="ledger-head">
          <h2 className="t-title"><TokenIcon ticker="BASE" size={18} />Live on Base mainnet</h2>
          <span className="t-meta">{pulse.proof.buys} verified {pulse.proof.buys === 1 ? "buy" : "buys"} · {pulse.proof.accounts} {pulse.proof.accounts === 1 ? "account" : "accounts"}</span>
          <a className="link" href={`${BASESCAN}/address/${pulse.router}`} target="_blank" rel="noopener noreferrer">Router {short(pulse.router)} <ArrowSquareOut className="icon" size={14} aria-hidden /><span className="sr-only">(opens in a new tab)</span></a>
        </div>
      )}
      {!!pulse.proof.gifts && <p className="t-meta">{pulse.proof.gifts} of these payments {pulse.proof.gifts === 1 ? "was a Nest sign-up gift" : "were Nest sign-up gifts"}.</p>}
      {recent.length > 0 && (
        <div className="buys-table" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead><tr><th>Latest buys (UTC)</th><th>Account</th><th>Bought</th><th className="r">Paid</th><th className="r">Transaction</th></tr></thead>
            <tbody>
              {recent.map((r) => (
                <tr key={r.tx}>
                  <td>{new Date(r.at).toISOString().slice(0, 16).replace("T", " ")}</td>
                  <td>{r.account}{r.team ? " (team)" : ""}</td>
                  <td><span className="logo-row">{r.bought.map((b) => <Tip key={b.ticker} label={`${b.tokens.toFixed(5)} ${b.ticker}`}><span tabIndex={0} aria-label={`${b.tokens.toFixed(5)} ${b.ticker}`}><TokenIcon ticker={b.ticker} size={20} /></span></Tip>)}</span></td>
                  <td className="r">{usd(r.paid)}</td>
                  <td className="r"><a className="link" href={`${BASESCAN}/tx/${r.tx}`} target="_blank" rel="noopener noreferrer">{short(r.tx)} <ArrowSquareOut className="icon" size={14} aria-hidden /><span className="sr-only">(opens in a new tab)</span></a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {recent.length > 0 && (
        <ul className="buys" aria-label="Latest buys">
          {recent.map((r) => (
            <li key={r.tx}>
              <a className="buy" href={`${BASESCAN}/tx/${r.tx}`} target="_blank" rel="noopener noreferrer">
                <Logos tickers={r.bought.map((b) => b.ticker)} size={22} />
                <span className="buy-paid t-data">{usd(r.paid)}</span>
                <span className="buy-who t-meta">{r.team ? "team · " : ""}{r.account}</span>
                <TimeAgo at={r.at} />
                <ArrowSquareOut className="icon" size={14} aria-hidden />
                <span className="sr-only">: bought {r.bought.map((b) => `${b.tokens.toFixed(5)} ${b.ticker}`).join(", ")}. Transaction on Basescan, opens in a new tab</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
