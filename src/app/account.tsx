"use client";

// The account parts, shared by the app (live data, real wallet calls) and the design gallery (examples, simulated calls).
import { useEffect, useRef, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import {
  ArrowClockwise, ArrowDownLeft, ArrowUpRight, ArrowsLeftRight, CaretDown, CaretRight, Copy, Moon, Sun, PaperPlaneTilt, CaretUp, Check, CheckCircle, CircleNotch, Fingerprint, LinkSimple, PencilSimple,
  ShieldCheck, SlidersHorizontal, XCircle,
} from "@phosphor-icons/react";
import { NestMark, Wordmark } from "./brand";
import { Rehearsal } from "./rehearsal";
import { StockSheet, type Market, type Sell } from "./stock";
import { driftBps, plan, weightsOf } from "../../skills/nest/scripts/lib/engine.mjs";
import { copy, Meter, Money, Sheet, Skeleton, Steps, Tip, TipProvider, toast, TokenIcon, Usdc, walletError, type Step } from "./ui";
import { PICKABLE, planInvestment, WEIGHT_DEFAULT, WEIGHT_MAX, WEIGHT_MIN } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";
import { INDEXES } from "@/lib/indexes";
import { AGENTS, AGENTS_FROM, agentsAbi, publicClient } from "@/lib/chain";
import { encodeFunctionData, getAddress, isAddress, type Hex } from "viem";

/** How long a rule that waits for Base to settle takes to buy: the usual minute, plus the lag Base's safe block is running at now. */
export const settleWait = (seconds?: number | null) => (seconds ? `about ${Math.max(2, Math.round((60 + seconds) / 60))} minutes` : "a few minutes");
// keep in %, limit in whole dollars, weights relative; settled: wait for Base to settle a payment before buying it
export type RuleDraft = { keep: number; picked: string[]; weights?: Record<string, number>; limit: number; settled?: boolean };
export type PayState = "investing" | "invested" | "kept" | "landed" | "failed" | "rebalancing" | "rebalanced" | "unchanged" | "selling" | "sold" | "unsold";
export type { Step };
export type Payment = { id: string; state: PayState; line: string; amount?: number; rest?: string; at: number; tickers?: string[]; steps: Step[]; note?: string; retry?: boolean; agent?: "bankr" };
export type Holding = { ticker: string; units: number; paid?: number; now?: number };
export type Week = { spent: number; cap: number }; // dollars invested in the last 7 days, and the most allowed in any 7 days
export type Prices = Record<string, number>; // ticker -> USD, from the stock's pool on Base
/** Selling to rebalance: the live sell limits (tokens a week each), whether older ones are still being cancelled on chain, and whether a rebalance was asked for. null: not deployed yet. */
export type Selling = { limits: { ticker: string; units: number; end: number }[]; cancelling: boolean; asked: boolean } | null;
export type SellingAction = "allow" | "stop" | "now";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const nameOf = (t: string) => STOCKS.find((s) => s.ticker === t)?.name ?? t;
const shortName = (t: string) => nameOf(t).replace(/,? (Inc\.?|Corporation|PBC|Corp\.?)$/i, "");
const PRESET_LIMITS = [20, 50, 100];
const shareOf = (picked: string[], weights: Record<string, number> = {}) => {
  const total = picked.reduce((s, t) => s + (weights[t] ?? WEIGHT_DEFAULT), 0);
  return (t: string) => (total ? (weights[t] ?? WEIGHT_DEFAULT) / total : 0);
};

// Ready-made mixes from stocks Nest can buy, equal weights: a starting point to edit, not a recommendation.
const BASKETS = INDEXES.map((i) => [i.name, i.members.filter((t) => PICKABLE.includes(t))] as const); // Nest's indexes (src/lib/indexes.ts)

/** A mix shared as a link, `?basket=NVDA:3,ANT:1`. Only stocks Nest can buy, weights clamped; it fills the rule, nothing more. */
export function basketFrom(search: string): { picked: string[]; weights: Record<string, number> } | null {
  const raw = new URLSearchParams(search).get("basket");
  if (!raw) return null;
  const entries = new Map(raw.split(",").map((p) => p.split(":")).filter(([t]) => PICKABLE.includes(t?.toUpperCase()))
    .map(([t, n]) => [t.toUpperCase(), Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(Number(n)) || WEIGHT_DEFAULT))]));
  return entries.size ? { picked: [...entries.keys()], weights: Object.fromEntries(entries) } : null;
}

/** Murmur's TimeAgo: relative time, exact time on hover. */
export function TimeAgo({ at }: { at: number }) {
  const [now, setNow] = useState(at);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const mins = Math.max(0, Math.round((now - at) / 60_000));
  const span = mins < 60 ? `${mins}m` : mins < 48 * 60 ? `${Math.round(mins / 60)}h` : `${Math.round(mins / 1440)}d`;
  // " ago" is its own span so a one-line phone row can drop it (globals.css).
  return <time dateTime={new Date(at).toISOString()} title={new Date(at).toUTCString()} className="muted">{mins < 1 ? "just now" : <>{span}<span className="ago"> ago</span></>}</time>;
}

/** Light or dark. The page starts in the visitor's last choice or their system setting (layout.tsx); without a choice it follows the system as it changes. */
function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement, system = matchMedia("(prefers-color-scheme: dark)");
    setDark(root.dataset.theme === "dark");
    const follow = () => { if (localStorage.getItem("nest.theme")) return; root.dataset.theme = system.matches ? "dark" : "light"; setDark(system.matches); };
    system.addEventListener("change", follow);
    return () => system.removeEventListener("change", follow);
  }, []);
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("nest.theme", next);
    setDark(!dark);
  };
  return (
    <button className="icon-btn" onClick={flip} aria-label={dark ? "Use light mode" : "Use dark mode"} title={dark ? "Light mode" : "Dark mode"}>
      {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </button>
  );
}

/** The header every page shares: brand, section links, the network, light or dark, and the wallet on the right. */
export function TopBar({ nav, right }: { nav?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <TipProvider>
    <header className="topbar">
      <a className="skip" href="#content">Skip to content</a>
      <div className="topbar-inner">
        <a className="brand" href="/" aria-label="Nest home">
          <NestMark size={28} />
          <Wordmark height={18} />
        </a>
        {nav}
        <div className="topbar-right">
          <Tip label="Nest runs on Base, Coinbase's network">
            <span className="net" tabIndex={0}><TokenIcon ticker="BASE" size={14} /><span className="net-name">Base</span></span>
          </Tip>
          <ThemeToggle />
          {right}
        </div>
      </div>
    </header>
    </TipProvider>
  );
}

/** The foot of every page. */
export function SiteFooter() {
  return (
    <footer className="site-foot">
      <div className="site-foot-in">
        <p>Not available to US persons. Stock tokens are issued by Coinbase and are not the shares themselves: no shareholder rights, such as voting. Unaudited software. Not investment advice.</p>
        <nav className="site-foot-links" aria-label="About Nest">
          <a className="link" href="https://github.com/Timidan/nest" target="_blank" rel="noopener noreferrer">Source code</a>
          <a className="link" href="https://x.com/Timidan_x" target="_blank" rel="noopener noreferrer">Updates on X</a>
          <a className="link" href="/terms">Terms and privacy</a>
        </nav>
      </div>
    </footer>
  );
}

/** A row of stock logos: at most `max`, then how many more. */
export function Logos({ tickers, size = 22, max = 4 }: { tickers: string[]; size?: number; max?: number }) {
  const shown = tickers.length > max ? tickers.slice(0, max - 1) : tickers;
  return (
    <span className="logo-row">
      {shown.map((t) => <TokenIcon key={t} ticker={t} size={size} />)}
      {tickers.length > shown.length && <span className="logo-more t-data" style={{ height: size, minWidth: size }}>+{tickers.length - shown.length}</span>}
    </span>
  );
}

/** What you have and how much of this week's limit is used. */
export function Summary({ usdc, inStocks, week, loading, rule, onEditRule, onSend }: { usdc: number; inStocks: number; week: Week | null; loading?: boolean; rule: RuleDraft | null; onEditRule: () => void; onSend?: () => void }) {
  return (
    <section className="summary" aria-label="Your money">
      <div>
        <span className="t-label">In your wallet</span>
        <span className="t-stat with-token"><TokenIcon ticker="USDC" size={22} />{loading ? <Skeleton w={110} h={28} /> : <Money value={usdc} />}</span>
        <span className="t-meta">USDC, yours to spend</span>
        {onSend && !loading && <button className="link-btn rule-edit" onClick={onSend}><PaperPlaneTilt className="icon" size={14} weight="bold" aria-hidden />Send</button>}
      </div>
      <div>
        <span className="t-label">In stocks</span>
        <span className="t-stat invested">{loading ? <Skeleton w={110} h={28} /> : <Money value={inStocks} currency />}</span>
        <span className="t-meta">at today&rsquo;s pool prices</span>
      </div>
      <div>
        <span className="t-label">Invested, last 7 days</span>
        {week ? (
          <>
            <span className="t-stat with-token"><TokenIcon ticker="USDC" size={22} /><Money value={week.spent} /> <span className="t-meta">of {week.cap.toLocaleString("en-US")}</span></span>
            <Meter value={week.spent} max={week.cap} label={`${usd(week.spent)} of ${usd(week.cap)} invested this week`} />
          </>
        ) : (
          <>
            <span className="t-stat muted">{loading ? <Skeleton w={110} h={28} /> : <Usdc value={0} size={22} />}</span>
            <span className="t-meta">{loading ? " " : "no weekly limit yet"}</span>
          </>
        )}
      </div>
      <div>
        <span className="t-label">Your rule</span>
        {loading ? <Skeleton w={110} h={28} /> : rule ? (
          <>
            <span className="t-stat with-token"><Logos tickers={rule.picked} size={22} />{100 - rule.keep}%</span>
            <span className="t-meta">of each payment</span>
            <button className="link-btn rule-edit" onClick={onEditRule}><PencilSimple className="icon" size={14} weight="bold" aria-hidden />Edit rule</button>
          </>
        ) : (
          <>
            <span className="t-stat muted">Off</span>
            <button className="btn btn-primary btn-s rule-edit" onClick={onEditRule}>Set your rule</button>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * Phones only (CSS shows it under 641px, in place of the summary grid): the balance as a wallet shows it, the three
 * things you do from here, then this week's limit and the rule, one line each.
 */
export function Balance({ usdc, inStocks, week, loading, rule, onEditRule, onSend, onReceive }: { usdc: number; inStocks: number; week: Week | null; loading?: boolean; rule: RuleDraft | null; onEditRule: () => void; onSend: () => void; onReceive: () => void }) {
  return (
    <section className="balance" aria-label="Your balance">
      <span className="balance-net t-meta"><TokenIcon ticker="BASE" size={12} />Base</span>
      <span className="balance-total">{loading ? <Skeleton w={150} h={44} /> : <Money value={usdc + inStocks} currency />}</span>
      <span className="balance-parts t-meta">
        {loading ? " " : <><Usdc value={usdc} size={14} /><span aria-hidden>·</span><span className="invested">{usd(inStocks)} in stocks</span></>}
      </span>
      <div className="balance-actions">
        <button onClick={onSend} disabled={loading}><span className="ring"><PaperPlaneTilt size={22} weight="bold" aria-hidden /></span>Send</button>
        <button onClick={onReceive} data-main><span className="ring"><ArrowDownLeft size={22} weight="bold" aria-hidden /></span>Receive</button>
        <button onClick={onEditRule} disabled={loading}><span className="ring"><SlidersHorizontal size={22} weight="bold" aria-hidden /></span>{rule || loading ? "Rule" : "Set rule"}</button>
      </div>
      <ul className="balance-lines">
        <li>
          <span>This week</span>
          {week ? <><Meter value={week.spent} max={week.cap} label={`${usd(week.spent)} of ${usd(week.cap)} invested this week`} /><span className="t-data">{usd(week.spent)} of {usd(week.cap)}</span></>
            : <span className="t-meta">{loading ? " " : "no weekly limit yet"}</span>}
        </li>
        <li>
          <span>Your rule</span>
          {rule ? <span className="with-token"><Logos tickers={rule.picked} size={20} /><span className="t-data">{100 - rule.keep}%<span className="rule-of"> of each payment</span></span></span>
            : <span className="t-meta">{loading ? " " : "Off"}</span>}
        </li>
      </ul>
    </section>
  );
}

/**
 * Stocks against keeping the same money as USDC: what the stock bought so far cost, what it is worth now at the pools'
 * prices, and the difference, in total and per stock. Only stock Nest bought counts (its cost is known).
 */
export function PnlCard({ rows }: { rows: Holding[] }) {
  const bought = rows.filter((h) => h.paid && h.now !== undefined);
  if (!bought.length) return null;
  const paid = bought.reduce((s, h) => s + h.paid!, 0), now = bought.reduce((s, h) => s + h.now!, 0), diff = now - paid;
  const up = diff >= 0, pct = paid ? (diff / paid) * 100 : 0;
  const money = (n: number) => { const a = Math.abs(n); return `${n < 0 ? "−" : "+"}$${a < 0.01 && a > 0 ? a.toFixed(4) : a.toFixed(2)}`; };
  const max = Math.max(paid, now);
  return (
    <section className="pnl" data-up={up || undefined} aria-label="Stocks against keeping it in USDC">
      <div className="pnl-head">
        <span className="t-label">{up ? "You’re up" : "You’re down"}, against keeping it in USDC</span>
        <span className="pnl-total">{diff < 0 ? "−" : "+"}$<Money value={Math.abs(diff)} digits={Math.abs(diff) > 0 && Math.abs(diff) < 0.01 ? 4 : 2} /></span>
        <span className="pnl-pct t-data">{`${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%`}</span>
      </div>
      <div className="pnl-bars">
        <div><span className="t-meta">Kept as USDC</span><span className="pnl-bar kept" style={{ width: `${(paid / max) * 100}%` }} /><span className="t-data">{usd(paid)}</span></div>
        <div><span className="t-meta">In stocks now</span><span className="pnl-bar now" style={{ width: `${(now / max) * 100}%` }} /><span className="t-data">{usd(now)}</span></div>
      </div>
      <ul className="pnl-rows">
        {bought.map((h) => {
          const d = h.now! - h.paid!, p = (d / h.paid!) * 100;
          return (
            <li key={h.ticker} data-up={d >= 0 || undefined}>
              <TokenIcon ticker={h.ticker} size={22} />
              <span>{shortName(h.ticker)}</span>
              <span className="t-data">{money(d)}</span>
              <span className="t-data pnl-p">{`${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(2)}%`}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Stock picks as logos. The name and price sit in a tooltip; a check marks each pick. Where there is no hover (phones), the ticker shows under each logo. */
export function StockPicks({ picked, onToggle, prices }: { picked: string[]; onToggle: (t: string) => void; prices?: Prices }) {
  return (
    <div className="picks" role="group" aria-label="Stocks to invest in">
      {PICKABLE.map((t) => {
        const on = picked.includes(t);
        return (
          <span className="pick-cell" key={t}>
            <Tip label={<><strong>{nameOf(t)}</strong>{prices?.[t] ? <span className="t-data"> {usd(prices[t])}</span> : null}</>}>
              <button className="pick" aria-pressed={on} aria-label={nameOf(t)} onClick={() => onToggle(t)}>
                <TokenIcon ticker={t} size={32} />
                {on && <span className="pick-check" aria-hidden><Check size={10} weight="bold" /></span>}
              </button>
            </Tip>
            <span className="pick-name" aria-hidden>{t}</span>
          </span>
        );
      })}
    </div>
  );
}

const ribbon = (a: number, b: number, c: number, d: number) => `M${a} 0C${a} 48 ${c} 48 ${c} 96L${d} 96C${d} 48 ${b} 48 ${b} 0Z`;
const centre = (m0: number, m1: number) => `M${m0} 0C${m0} 48 ${m1} 48 ${m1} 96`;

/** The rule as a picture: one payment flowing into what is kept and what is invested, stock by stock. */
export function SplitFlow({ keep: rule, picked, weights, limit, spent = 0, held = {}, amount = 100, action }: {
  keep: number; picked: string[]; weights?: Record<string, number>; limit: number; spent?: number; held?: Record<string, number>; amount?: number; action?: React.ReactNode;
}) {
  // Worked out by the function the operator itself uses, from the same inputs: what is left of this week's limit, what
  // the wallet already holds of each pick (dollars), and the minimum buy (MIN_LEG). The picture and a real payment cannot disagree.
  const units = (n: number) => Math.round(n * 1e6);
  const plan = planInvestment(units(amount), { keepBps: Math.round(rule * 100), stocks: picked, weights, weeklyCap: units(limit) }, units(spent), 0,
    Object.fromEntries(Object.entries(held).map(([t, v]) => [t, units(v)])));
  const invested = plan.legs.reduce((s, l) => s + l.usdcIn, 0) / 1e6, kept = amount - invested;
  const short = plan.legs.length > 0 && invested + 0.005 < (amount * (100 - rule)) / 100; // less than the rule's share: the weekly limit
  const keep = (kept / amount) * 100, invest = 100 - keep;
  const split = 100 + 2 * keep; // where the payment bar divides, in a 400-wide drawing
  const shown = plan.legs.slice(0, 4);
  const why = plan.legs.length ? (short ? "what is left of your weekly limit" : "") : picked.length ? plan.skipped ?? "" : "pick a stock";
  return (
    <div className="flow">
      <div className="flow-pay">
        <TokenIcon ticker="USDC" size={20} />
        <span className="t-data">If <strong>{amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</strong> lands</span>
        {action ?? <span className="t-meta">example payment</span>}
      </div>
      <svg className="flow-ribbons" viewBox="0 0 400 96" preserveAspectRatio="none" role="img"
        aria-label={`Example: of a ${usd(amount)} payment, ${usd(kept)} stays as USDC and ${usd(invested)} is invested${plan.legs.length ? ` in ${plan.legs.map((l) => nameOf(l.ticker)).join(", ")}` : ""}.${why ? ` ${why}.` : ""}`}>
        <path className="rib-kept" d={ribbon(100, split, 100 - keep, 100 + keep)} />
        <path className="rib-inv" d={ribbon(split, 300, 300 - invest, 300 + invest)} />
        <path className="rib-line" d={centre((100 + split) / 2, 100)} />
        <path className="rib-line on-inv" d={centre((split + 300) / 2, 300)} />
      </svg>
      <div className="flow-ends" aria-hidden>
        <div className="flow-end">
          <span className="t-label">Kept</span>
          <span className="flow-amount with-token"><TokenIcon ticker="USDC" size={24} /><Money value={kept} /></span>
          <span className="t-meta">stays as USDC</span>
        </div>
        <div className="flow-end">
          <span className="t-label invested">Invested</span>
          <span className="flow-amount invested with-token"><TokenIcon ticker="USDC" size={24} /><Money value={invested} /></span>
          {why && <span className="t-meta flow-why">{why}</span>}
          {shown.length > 0 && <span className="flow-legs">
            {shown.map((l) => (
              <span className="flow-row" key={l.ticker}>
                <TokenIcon ticker={l.ticker} size={18} />
                <span className="t-meta">{usd(l.usdcIn / 1e6)}</span>
              </span>
            ))}
            {plan.legs.length > shown.length && <span className="t-meta">+{plan.legs.length - shown.length} more</span>}
          </span>}
        </div>
      </div>
    </div>
  );
}

// The landing page and the signed-in app render the rule in different places, so signing in remounts it.
// The draft is carried across, so a rule shaped before signing in is still there after.
let carried: (RuleDraft & { other: string }) | null = null;

/**
 * The rule: drag the split, pick stocks, set a weekly cap, then review and sign once.
 * `onAllow` does the signing (real in the app, simulated in the gallery) and throws if the user cancels.
 */
export function RulePanel(props: {
  saved: RuleDraft | null;
  signedIn: boolean;
  wallet?: string;
  prices?: Prices;
  settleSeconds?: number | null; // how long Base is taking to settle a block right now, for the wait the user is told about
  unavailable?: string; // why Allow cannot work yet, said plainly next to the button
  spent?: number; // dollars already invested this week, so the picture and a rehearsal respect what is left of the limit
  held?: Record<string, number>; // dollars the wallet already holds of each stock: new money goes to what is furthest below target
  onSignIn: () => Promise<void>;
  onAllow: (rule: RuleDraft) => Promise<void>;
  onTurnOff: () => Promise<string | void>; // may return what to say instead of the usual confirmation
  bare?: boolean; // inside a sheet, which carries the title: no panel heading of its own
  onDone?: () => void; // after a rule is signed or turned off
}) {
  const { saved, signedIn, wallet, unavailable, prices } = props;
  const [keep, setKeep] = useState(carried?.keep ?? saved?.keep ?? 80);
  const [picked, setPicked] = useState<string[]>(carried?.picked ?? saved?.picked ?? ["NVDA", "ANT"]);
  const [weights, setWeights] = useState<Record<string, number>>(carried?.weights ?? saved?.weights ?? {});
  const [limit, setLimit] = useState(carried?.limit ?? saved?.limit ?? 20);
  const [other, setOther] = useState(carried?.other ?? (saved && !PRESET_LIMITS.includes(saved.limit) ? String(saved.limit) : "")); // a typed weekly limit
  const [settled, setSettled] = useState(carried?.settled ?? saved?.settled ?? false);
  useEffect(() => { carried = { keep, picked, weights, limit, other, settled }; }, [keep, picked, weights, limit, other, settled]);
  const [fromLink, setFromLink] = useState(false); // a shared basket fills the rule until it is signed
  const [followed, setFollowed] = useState(""); // the index a Follow tap filled it with
  const [flash, setFlash] = useState(0); // the card shows it took the index
  const [notUs, setNotUs] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(""); // names the stock just tapped: phones have no hover for the tooltip
  const [mixShown, setMixShown] = useState(() => Object.values(carried?.weights ?? saved?.weights ?? {}).some((v) => v !== WEIGHT_DEFAULT));
  // The account reloads every 15 s; only a real change to the saved rule resets the draft, never a mid-edit reload.
  const savedKey = JSON.stringify(saved);
  useEffect(() => {
    if (!saved) return;
    setKeep(saved.keep);
    setLimit(saved.limit);
    setOther(PRESET_LIMITS.includes(saved.limit) ? "" : String(saved.limit));
    setSettled(!!saved.settled);
    if (!fromLink) { setPicked(saved.picked); setWeights(saved.weights ?? {}); } // a shared basket replaces only the stocks
  }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const signedInNow = useRef(signedIn);
  signedInNow.current = signedIn;
  useEffect(() => {
    const take = (e?: Event) => {
      const b = basketFrom(location.search);
      if (!b) return;
      setPicked(b.picked); setWeights(b.weights); setFromLink(true);
      const name = (e as CustomEvent<string> | undefined)?.detail;
      if (!name) return;
      setFollowed(name);
      setSaid(`${name} index: ${b.picked.map(shortName).join(", ")}.${signedInNow.current ? "" : " Sign in below to turn it on."}`);
      setFlash((n) => n + 1);
    };
    take();
    addEventListener("nest:basket", take);
    return () => removeEventListener("nest:basket", take);
  }, []);
  const invest = 100 - keep;
  const cap = `$${limit.toLocaleString("en-US")}`;
  const w = (t: string) => weights[t] ?? WEIGHT_DEFAULT;
  const share = shareOf(picked, weights);
  const mix = (list: string[]) => list.map((t) => `${t}:${w(t)}`).join();
  const unchanged = !!saved && saved.keep === keep && saved.limit === limit && saved.picked.join() === picked.join()
    && mix(picked) === saved.picked.map((t) => `${t}:${saved.weights?.[t] ?? WEIGHT_DEFAULT}`).join() && !!saved.settled === settled;
  const wait = settleWait(props.settleSeconds);
  const state = !saved ? (fromLink ? (followed ? `${followed} index` : "Shared basket") : "Off") : unchanged ? "On" : "Edited, not saved";
  const pickBasket = (name: string, list: readonly string[]) => { setPicked([...list]); setWeights({}); setSaid(`${name} basket: ${list.map(nameOf).join(", ")}`); };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast(walletError(e)); } finally { setBusy(false); }
  };
  const sign = () => run(async () => {
    await props.onAllow({ keep, picked, weights: Object.fromEntries(picked.map((t) => [t, w(t)])), limit, settled });
    setReview(false);
    props.onDone?.();
    if (fromLink) { setFromLink(false); history.replaceState(null, "", location.pathname); }
    toast(`Rule is on: Nest invests up to ${cap} a week`);
  });

  return (
    <section className="panel rule-panel" id="rule" aria-labelledby={props.bare ? undefined : "rule-title"} aria-label={props.bare ? "Your rule" : undefined} data-flash={flash ? flash % 2 : undefined}>
      {!props.bare && (
        <div className="panel-head">
          <h2 className="t-title" id="rule-title">Your rule</h2>
          <span className="t-meta state" data-on={state === "On" || undefined}>{state}</span>
        </div>
      )}

      <SplitFlow
        keep={keep} picked={picked} weights={weights} limit={limit} spent={props.spent} held={props.held}
        action={<Rehearsal rule={{ keep, picked, weights, limit }} amount={100} account={wallet} spent={props.spent} unavailable={unavailable} onSignIn={signedIn ? undefined : () => run(props.onSignIn)} />}
      />

      <div className="split-legend t-meta">
        <span>Keep {keep}%</span>
        <span className="invested">Invest {invest}%</span>
      </div>
      <div className="split-wrap">
      <input
        className="split" type="range" min={0} max={100} step={5} value={keep}
        onChange={(e) => setKeep(Math.min(95, Math.max(20, +e.target.value)))}
        aria-label="Split of each payment" aria-valuetext={`Keep ${keep}%, invest ${invest}%`}
        style={{ "--keep": `${keep}%` } as React.CSSProperties}
      />
      <span className="split-stop" style={{ left: "20%" }} aria-hidden /><span className="split-stop" style={{ left: "95%" }} aria-hidden />
      </div>

      <div className="rule-row">
        <div className="mix-head">
          <span className="t-label">Invest in</span>
          {picked.length > 1 && !mixShown && <button className="link-btn" aria-expanded={false} onClick={() => setMixShown(true)}>{picked.every((t) => w(t) === WEIGHT_DEFAULT) ? "Equal weights · Customise" : "Custom weights · Edit"}</button>}
        </div>
        <div className="row baskets" role="group" aria-label="Baskets">
          {BASKETS.map(([name, list]) => (
            <button key={name} className="chip" aria-pressed={picked.join() === list.join()} onClick={() => pickBasket(name, list)}>{name}</button>
          ))}
        </div>
        <StockPicks picked={picked} prices={prices} onToggle={(t) => { setSaid(`${nameOf(t)} ${picked.includes(t) ? "removed" : "added"}`); setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t])); }} />
        <p className="t-body-sm said" aria-live="polite" data-empty={picked.length && !said ? true : undefined}>{picked.length ? said : "Pick at least one stock."}</p>
      </div>

      {picked.length > 1 && mixShown && (
        <div className="rule-row">
          <div className="mix-head">
            <span className="t-label">Mix</span>
            <button className="link-btn" aria-expanded onClick={() => setMixShown(false)}>Hide</button>
          </div>
          <>
          <ul className="weights" aria-label="Mix of the invested share">
            {picked.map((t) => (
              <li key={t}>
                <Tip label={nameOf(t)}><span tabIndex={0} aria-label={nameOf(t)}><TokenIcon ticker={t} size={22} /></span></Tip>
                <input
                  type="range" min={WEIGHT_MIN} max={WEIGHT_MAX} value={w(t)} onChange={(e) => setWeights((x) => ({ ...x, [t]: +e.target.value }))}
                  aria-label={`${nameOf(t)} weight`} aria-valuetext={`${Math.round(share(t) * 100)}% of the invested share`}
                />
                <span className="t-data r">{Math.round(share(t) * 100)}%</span>
              </li>
            ))}
          </ul>
          <button className="link-btn" onClick={() => copy(`${location.origin}/?basket=${mix(picked)}`, "Basket link")}>
            <LinkSimple className="icon" size={16} aria-hidden />Copy a link to this mix
          </button>
          </>
        </div>
      )}

      <div className="rule-row inline">
        <span className="t-label">Most per week</span>
        <div className="track" role="group" aria-label="Most per week">
          {PRESET_LIMITS.map((v) => <button key={v} aria-pressed={!other && limit === v} onClick={() => { setOther(""); setLimit(v); }}>${v}</button>)}
          <label className="track-other" data-on={other ? true : undefined}>
            <span aria-hidden>$</span>
            <input
              inputMode="numeric" autoComplete="off" placeholder="Other" value={other} aria-label="Another amount a week, in whole dollars"
              style={{ width: `${Math.max(5, other.length) + 0.5}ch` }}
              onChange={(e) => { const v = e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 9); setOther(v); setLimit(v ? +v : PRESET_LIMITS[0]); }}
            />
          </label>
        </div>
      </div>

      {props.signedIn && ( // a real rule's setting; the landing page's rule is a simulator
        <label className="check">
          <input type="checkbox" checked={settled} onChange={(e) => setSettled(e.target.checked)} />
          <span>
            Wait for Base to settle each payment
            <span className="check-note">Buys {wait} after it lands, not about one</span>
          </span>
        </label>
      )}

      {saved && (
        <div className="row">
          <span className="state-line"><CheckCircle className="icon" size={18} aria-hidden />On · up to ${saved.limit.toLocaleString("en-US")} a week</span>
          <button className="btn btn-quiet" disabled={busy} onClick={() => run(async () => { toast((await props.onTurnOff()) || "Rule turned off. Nothing new will be invested."); props.onDone?.(); })}>Turn off</button>
        </div>
      )}
      {unchanged ? null : !signedIn ? (
        <div className="row">
          <button className="btn btn-primary" disabled={busy} data-loading={busy} onClick={() => run(props.onSignIn)}>
            {busy ? <CircleNotch className="icon spin" size={18} weight="bold" aria-hidden /> : <Fingerprint className="icon" size={18} weight="bold" aria-hidden />}
            Sign in with a passkey
          </button>
        </div>
      ) : (
        <>
          {!saved && (
            <label className="check">
              <input type="checkbox" checked={notUs} onChange={(e) => setNotUs(e.target.checked)} />
              <span>I am not a US person and I am not in the US.</span>
            </label>
          )}
          <div className="row">
            <button className="btn btn-primary" disabled={!picked.length || (!saved && !notUs) || !!unavailable} onClick={() => setReview(true)}>
              {saved ? "Review changes" : `Allow up to ${cap} a week`}
            </button>
            {saved && <button className="link-btn" onClick={() => { setKeep(saved.keep); setPicked(saved.picked); setWeights(saved.weights ?? {}); setLimit(saved.limit); setOther(PRESET_LIMITS.includes(saved.limit) ? "" : String(saved.limit)); setSettled(!!saved.settled); }}>Discard changes</button>}
            {(unavailable || saved) && <span className="t-body-sm">{unavailable ?? "Your current rule runs until you sign."}</span>}
          </div>
        </>
      )}

      {/* Review step, after Uniswap's review modal: what you are allowing, then one signature. */}
      <Dialog.Root open={review} onOpenChange={(o) => !busy && setReview(o)}>
        <Dialog.Portal>
          <Dialog.Backdrop className="backdrop" />
          <Dialog.Popup className="dialog">
            <Dialog.Title className="t-heading">Review your rule</Dialog.Title>
            <Dialog.Description className="t-body-sm">
              {saved ? "Replaces your current rule. The last 7 days count toward the new limit." : "One signature. Cancel any time."}
            </Dialog.Description>
            <table className="table">
              <tbody>
                <tr><td className="muted">From each payment</td><td className="r">Keep {keep}% · invest {invest}%</td></tr>
                {picked.map((t, i) => (
                  <tr key={t}>
                    <td className="muted">{i === 0 ? "Invest in" : ""}</td>
                    <td className="r"><span className="with-token end"><TokenIcon ticker={t} size={20} />{shortName(t)}{picked.length > 1 && <span className="t-data">{Math.round(share(t) * 100)}%</span>}</span></td>
                  </tr>
                ))}
                <tr><td className="muted">Most per week</td><td className="r">{cap}</td></tr>
                <tr><td className="muted">Time to buy</td><td className="r">{settled ? wait[0].toUpperCase() + wait.slice(1) : "About a minute"}</td></tr>
                {wallet && <tr><td className="muted">Stocks go to</td><td className="r">Your wallet {short(wallet)}</td></tr>}
              </tbody>
            </table>
            <div className="dialog-actions">
              <Dialog.Close className="btn btn-quiet" disabled={busy}>Cancel</Dialog.Close>
              <button className="btn btn-primary" onClick={sign} disabled={busy} data-loading={busy}>
                {busy ? <><CircleNotch className="icon spin" size={18} weight="bold" aria-hidden />Waiting for your wallet…</> : <><Fingerprint className="icon" size={18} weight="bold" aria-hidden />Sign and turn on</>}
              </button>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}

const STATE_LOOK: Record<PayState, { word: string; Icon: typeof CheckCircle; tone?: string }> = {
  investing: { word: "Investing", Icon: CircleNotch },
  invested: { word: "Invested", Icon: CheckCircle },
  kept: { word: "Kept as USDC", Icon: ShieldCheck, tone: "warning" },
  landed: { word: "Landed", Icon: ArrowDownLeft },
  failed: { word: "Not invested", Icon: XCircle, tone: "error" },
  rebalancing: { word: "Rebalancing", Icon: CircleNotch },
  rebalanced: { word: "Rebalanced", Icon: ArrowsLeftRight },
  unchanged: { word: "Not rebalanced", Icon: XCircle, tone: "warning" },
  selling: { word: "Selling", Icon: CircleNotch },
  sold: { word: "Sold", Icon: ArrowUpRight },
  unsold: { word: "Not sold", Icon: XCircle, tone: "warning" },
};

/** Activity: each payment is a row; opening one shows what happened to it, step by step, with its transactions. */
export function Activity({ rows, empty, loading, onRetry }: { rows: Payment[]; empty?: React.ReactNode; loading?: boolean; onRetry?: (id: string) => Promise<void> }) {
  const [retrying, setRetrying] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null); // by id, so an open receipt follows the payment as it moves on
  const open = rows.find((p) => p.id === openId) ?? null;
  const look = open ? STATE_LOOK[open.state] : null;
  const [all, setAll] = useState(false); // the latest six, so Activity stays level with Add money beside it
  return (
    <section className="panel" id="activity" aria-labelledby="activity-title">
      <div className="panel-head"><h2 className="t-title" id="activity-title">Activity</h2></div>
      {loading ? (
        <div className="stack-s">{[0, 1, 2].map((i) => <Skeleton key={i} h={44} />)}</div>
      ) : rows.length === 0 ? empty : (
        <ul className="tape">
          {(all ? rows : rows.slice(0, 6)).map((p) => {
            const { word, Icon, tone } = STATE_LOOK[p.state];
            return (
              <li key={p.id}>
                <button className="tape-row" onClick={() => setOpenId(p.id)} aria-label={`${word}${p.agent === "bankr" ? " by Bankr" : ""}, ${p.line}. Show details`}>
                  <span className="tape-state" style={{ color: tone ? `var(--${tone})` : undefined }}>
                    <Icon className={`icon${p.state === "investing" || p.state === "rebalancing" || p.state === "selling" ? " spin" : ""}`} size={16} aria-hidden />
                    {word}
                    {p.agent === "bankr" && <img className="tape-agent" src="/tokens/BANKR.png" alt="by Bankr" width={16} height={16} />}
                  </span>
                  <TimeAgo at={p.at} />
                  <span className="muted tape-line">
                    {p.tickers?.length ? <Logos tickers={p.tickers} size={18} /> : null}
                    {p.amount !== undefined ? <><Usdc value={p.amount / 1e6} /><span className={p.tickers?.length ? "tape-rest" : "tape-text"}> {p.rest}</span></> : <span className="tape-text">{p.line}</span>}
                  </span>
                  <CaretRight className="icon row-caret" size={14} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 6 && <button className="link-btn rule-edit" onClick={() => setAll(!all)}>{all ? "Show the latest six" : `Show all ${rows.length}`}</button>}
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)} title={look ? <span className="tape-state"><look.Icon className="icon" size={18} aria-hidden />{look.word}</span> : ""}>
        {open && (
          <>
            <Steps steps={open.steps} />
            {open.note && <p className="t-body-sm">{open.note}</p>}
            {open.retry && onRetry && (
              <div><button className="btn btn-secondary" disabled={retrying} data-loading={retrying} onClick={async () => { setRetrying(true); try { await onRetry(open.id); setOpenId(null); } finally { setRetrying(false); } }}>
                {retrying ? <CircleNotch className="icon spin" size={18} weight="bold" aria-hidden /> : <ArrowClockwise className="icon" size={18} weight="bold" aria-hidden />}Try the buy again
              </button></div>
            )}
          </>
        )}
      </Sheet>
    </section>
  );
}

/**
 * Back to your mix: each stock's share against the rule's target, and where new pay goes first (the operator buys the
 * stocks furthest below target with each payment: the engine's invest plan, the same one the Bankr skill runs). With
 * selling allowed, Nest also sells what is over target once a week to buy what is under (NestRebalancer).
 */
function MixSheet({ open, onClose, values, targets, selling, onSelling }: { open: boolean; onClose: () => void; values: Record<string, number>; targets: Record<string, number>; selling?: Selling; onSelling?: (what: SellingAction) => Promise<string | void> }) {
  const now = weightsOf(values, targets);
  const behind = plan({ values, cash: 0, targets, mode: "invest", minTrade: 1e-6 }).wants.sort((a, b) => b.usd - a.usd); // every gap, however small
  const [busy, setBusy] = useState<SellingAction | null>(null);
  const act = async (what: SellingAction) => {
    setBusy(what);
    try { const said = await onSelling?.(what); if (said) toast(said); } catch (e) { toast(walletError(e)); } finally { setBusy(null); }
  };
  // Held picks Nest may not sell yet: after a rebalance buys a new stock, it can be added under the same mix.
  const unlisted = selling ? Object.keys(targets).filter((t) => (values[t] ?? 0) > 0 && !selling.limits.some((l) => l.ticker === t)) : [];
  const selling_ = selling === undefined ? null : !selling ? (
    <p className="t-body-sm">Nest can also sell what is over target to buy what is under, once its rebalancer is deployed.</p>
  ) : selling.cancelling ? (
    <p className="t-body-sm">Cancelling your earlier sell limits on Base. You can allow selling again in a few minutes.</p>
  ) : selling.limits.length ? (
    <>
      <table className="table">
        <thead><tr><th>Nest may sell</th><th className="r">A week, at most</th></tr></thead>
        <tbody>
          {selling.limits.map((l) => (
            <tr key={l.ticker}><td><span className="with-token"><TokenIcon ticker={l.ticker} size={20} /><span>{shortName(l.ticker)}</span></span></td><td className="r">{l.units.toFixed(5)} {l.ticker}c</td></tr>
          ))}
        </tbody>
      </table>
      <p className="t-body-sm">Once a week Nest sells some of what is over target and buys what is under with it, in one transaction checked against Chainlink prices. Never to cash. Limits reset every 7 days and end {new Date(Math.min(...selling.limits.map((l) => l.end))).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.</p>
      <div className="row">
        <button className="btn btn-secondary" disabled={!!busy || selling.asked} data-loading={busy === "now"} onClick={() => act("now")}>
          {busy === "now" ? <CircleNotch className="icon spin" size={18} weight="bold" aria-hidden /> : <ArrowsLeftRight className="icon" size={18} weight="bold" aria-hidden />}{selling.asked ? "Asked, checking soon" : "Rebalance now"}
        </button>
        {unlisted.length > 0 && <button className="link-btn" disabled={!!busy || !onSelling} onClick={() => act("allow")}>Allow {unlisted.map(shortName).join(", ")} too</button>}
        <button className="link-btn" disabled={!!busy} onClick={() => act("stop")}>Stop selling</button>
      </div>
    </>
  ) : (
    <>
      <p className="t-body-sm">Let Nest also sell what is over target, up to a quarter of each stock a week, to buy what is under. Your wallet asks once for each stock you hold.</p>
      <div><button className="btn btn-primary" disabled={!!busy || !onSelling} data-loading={busy === "allow"} onClick={() => act("allow")}>
        {busy === "allow" && <CircleNotch className="icon spin" size={18} weight="bold" aria-hidden />}Allow selling
      </button></div>
    </>
  );
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()} title="Back to your mix">
      <table className="table">
        <thead><tr><th>Stock</th><th className="r">Now</th><th className="r">Target</th></tr></thead>
        <tbody>
          {Object.keys(targets).map((t) => (
            <tr key={t}>
              <td><span className="with-token"><TokenIcon ticker={t} size={20} /><span>{shortName(t)}</span></span></td>
              <td className="r">{(now[t] * 100).toFixed(0)}%</td>
              <td className="r">{(targets[t] * 100).toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {behind.length
        ? <p className="t-body-sm">Your next payments go to {behind.map((w) => `${shortName(w.ticker)} (${w.usd < 0.01 ? "under a cent" : usd(w.usd)} behind)`).join(", ")} first.</p>
        : <p className="t-body-sm">Every stock is at its target.</p>}
      {selling_ && <><h3 className="t-title">Selling to rebalance</h3>{selling_}</>}
    </Sheet>
  );
}

/**
 * An integration, drawn: its logo, a strand that draws across when the card comes into view, and the Nest mark, then
 * its one control. The picture says what it connects; the control is the only word.
 */
function LinkCard({ logo, label, title, line, children }: { logo: string; label: string; title: string; line: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return setSeen(true);
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section className="link-card" aria-label={label} ref={ref} data-seen={seen || undefined}>
      <div className="link-pic" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element -- a 96px static logo */}
        <img src={logo} width={36} height={36} alt="" />
        <svg className="link-strand" viewBox="0 0 120 24" width="120" height="24"><path className="link-guide" d="M2 16C30 2 52 2 60 12S92 22 118 8" /><path d="M2 16C30 2 52 2 60 12S92 22 118 8" pathLength={1} /></svg>
        <NestMark size={36} />
      </div>
      <div className="link-copy"><h3 className="t-title">{title}</h3><p className="t-body-sm">{line}</p></div>
      {children}
    </section>
  );
}

/** Bankr on the landing page: one line for the user's Bankr agent, which installs Nest's skill. */
export function BankrCard({ skillUrl }: { skillUrl?: string }) {
  const line = skillUrl ? `install the nest skill from ${skillUrl}` : "";
  return (
    <LinkCard logo="/tokens/BANKR.png" label="Bankr" title="Bankr agent" line="Copy one line into Bankr. Your agent reads your Nest’s rule and, once you approve it in the app, invests your Nest’s USDC for you.">
      <button className="btn btn-secondary btn-s" disabled={!line} onClick={() => copy(line, "Bankr line")}>
        <Copy className="icon" size={16} aria-hidden />{line ? "Copy Bankr line" : "Bankr: soon"}
      </button>
    </LinkCard>
  );
}

type SendTx = (tx: { from: Hex; to: Hex; data: Hex }) => Promise<unknown>;
type TelegramLink = { linked: boolean; onConnect: () => Promise<string>; onDisconnect: () => Promise<void> };
/** The agent this Nest wallet approved on NestAgents (latest AgentSet with rights), read from Base in 50,000-block steps. */
async function seatedAgent(account: Hex): Promise<Hex | null> {
  const tip = await publicClient.getBlockNumber(), last = new Map<Hex, number>();
  for (let from = AGENTS_FROM; from <= tip; from += 50_000n) {
    const to = from + 49_999n < tip ? from + 49_999n : tip;
    for (const l of await publicClient.getLogs({ address: AGENTS!, event: agentsAbi[2], args: { account }, fromBlock: from, toBlock: to })) last.set(l.args.agent!, l.args.rights!);
  }
  return [...last].reverse().find(([, r]) => r > 0)?.[0] ?? null;
}

/**
 * Seats: what is plugged into this Nest, as small buttons, each opening its sheet. A connected seat shows the partner's
 * own colours and says On; an empty one is grey and says Off. Bankr is the first agent seat: once this wallet approves
 * a Bankr wallet on Base, that agent can buy this Nest's picks with its USDC. Telegram is the alerts seat.
 */
export function Seats({ account, skillUrl, sendTx, bankr, ready = true, telegram }: { account: Hex; skillUrl?: string; sendTx?: SendTx; bankr: boolean; ready?: boolean; telegram?: TelegramLink }) {
  const [open, setOpen] = useState<"bankr" | "telegram" | null>(null);
  const [agent, setAgent] = useState<Hex | null | undefined>(undefined); // undefined: not read yet, so never shown as empty
  const [unread, setUnread] = useState(false); // Base did not answer: said so, with a retry, never shown as Off
  const live = !!(AGENTS && sendTx);
  const read = () => { setUnread(false); seatedAgent(account).then(setAgent, () => { setAgent(undefined); setUnread(true); }); };
  useEffect(() => { if (live) read(); }, [account, live]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheet = (id: "bankr" | "telegram") => ({ open: open === id, onOpenChange: (o: boolean) => setOpen(o ? id : null) });
  return (
    <>
      <div className="seats" role="group" aria-label="Agents and alerts">
        {bankr && <SeatButton logo="/tokens/BANKR.png" name="Bankr" on={!!agent} state={agent ? "On" : agent === null || !live ? "Off" : ""} onClick={() => setOpen("bankr")} />}
        {telegram && <SeatButton logo="/tokens/TELEGRAM.png" name="Telegram" on={telegram.linked} state={telegram.linked ? "On" : "Off"} onClick={() => setOpen("telegram")} />}
      </div>
      {bankr && <Sheet {...sheet("bankr")} title="Bankr agent"><BankrSeat account={account} skillUrl={skillUrl} sendTx={live ? sendTx : undefined} agent={agent} setAgent={setAgent} unread={unread} retry={read} ready={ready} /></Sheet>}
      {telegram && <Sheet {...sheet("telegram")} title="Telegram alerts"><TelegramSeat {...telegram} /></Sheet>}
    </>
  );
}

function SeatButton({ logo, name, on, state, onClick }: { logo: string; name: string; on: boolean; state: string; onClick: () => void }) {
  return (
    <button type="button" className="seat" data-on={on || undefined} onClick={onClick}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a 40px static logo */}
      <img src={logo} width={20} height={20} alt="" />
      {name}{state && <span className="seat-state">{state}</span>}
    </button>
  );
}

/** The Bankr seat: the line for the agent, then (once seats are live) approve its wallet or remove it, one wallet transaction each. */
function BankrSeat({ account, skillUrl, sendTx, agent, setAgent, unread, retry, ready }: { account: Hex; skillUrl?: string; sendTx?: SendTx; agent: Hex | null | undefined; setAgent: (a: Hex | null) => void; unread: boolean; retry: () => void; ready: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const line = skillUrl ? `install the nest skill from ${skillUrl} and connect it to my Nest ${account}` : "";
  const set = async (who: Hex, rights: number) => {
    setBusy(true);
    try {
      await sendTx!({ from: account, to: AGENTS!, data: encodeFunctionData({ abi: agentsAbi, functionName: "setAgent", args: [who, rights] }) });
      let seen = false;
      for (let i = 0; i < 20 && !seen; i++) { // until Base shows it
        seen = (await publicClient.readContract({ address: AGENTS!, abi: agentsAbi, functionName: "rightsOf", args: [account, who] }).catch(() => -1)) === rights;
        if (!seen) await new Promise((r) => setTimeout(r, 1500));
      }
      if (!seen) { toast("Sent. Base has not shown it yet; this updates once it does."); setTimeout(retry, 15_000); return; }
      setAgent(rights ? who : null); setText("");
      toast(rights ? "Bankr is on. It can buy your picks with this Nest’s USDC." : "Bankr is off. That wallet can no longer buy for this Nest.");
    } catch (e) { toast(walletError(e)); } finally { setBusy(false); }
  };
  const valid = isAddress(text.trim()) && text.trim().toLowerCase() !== account.toLowerCase();
  return (
    <div className="seat-sheet">
      {sendTx ? (
        <dl className="seat-terms">
          <dt>Can</dt><dd>Buy your picks with this Nest’s USDC. The stock lands here; Bankr pays the gas.</dd>
          <dt>Can’t</dt><dd>Send money anywhere else, buy other stocks, or sell.</dd>
        </dl>
      ) : <p className="t-body-sm">Copy one line into Bankr. Your agent reads your Nest’s rule.</p>}
      {sendTx && !ready && <p className="t-meta">Bankr can buy for this Nest once its rule is on Base, which happens with Nest’s first buy. You can approve it now.</p>}
      {sendTx && unread && <p className="row"><span className="t-meta">Unable to read Bankr’s seat from Base.</span><button className="link-btn" onClick={retry}>Try again</button></p>}
      <button className="btn btn-secondary btn-s" disabled={!line} onClick={() => copy(line, "Bankr line")}>
        <Copy className="icon" size={16} aria-hidden />{line ? "Copy Bankr line" : "Bankr: soon"}
      </button>
      {sendTx && agent && (
        <p className="row"><span className="t-meta">Approved: {short(agent)}</span><button className="link-btn" disabled={busy} onClick={() => set(agent, 0)}>Remove</button></p>
      )}
      {sendTx && agent === null && (
        <form className="seat-form" onSubmit={(e) => { e.preventDefault(); if (valid) set(getAddress(text.trim()), 1); }}>
          <label className="field">
            <span className="t-meta">Your Bankr wallet on Base</span>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck={false} />
          </label>
          <button className="btn btn-primary btn-s" disabled={!valid || busy} data-loading={busy}>
            {busy && <CircleNotch className="icon spin" size={16} weight="bold" aria-hidden />}Approve Bankr
          </button>
        </form>
      )}
    </div>
  );
}

/**
 * The Telegram seat: Nest's bot tells this chat when money lands, is invested or is rebalanced. Connect signs a free
 * message and returns a one-time link to the bot; opening it and pressing Start links the chat.
 */
function TelegramSeat({ linked, onConnect, onDisconnect }: TelegramLink) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch (e) { toast(walletError(e)); } finally { setBusy(false); } };
  return (
    <div className="seat-sheet">
      <p className="t-body-sm">A message when USDC lands, when it is invested and when your mix rebalances.</p>
      {linked ? (
        <p className="row"><span className="t-meta">Connected</span><button className="link-btn" disabled={busy} onClick={() => run(async () => { await onDisconnect(); setUrl(null); })}>Disconnect</button></p>
      ) : url ? (
        <p className="row"><a className="btn btn-primary btn-s" href={url} target="_blank" rel="noopener noreferrer">Open Telegram</a><span className="t-meta"><CircleNotch className="icon spin" size={14} aria-hidden /> Waiting for Start in Telegram</span></p>
      ) : (
        <button className="btn btn-primary btn-s" disabled={busy} data-loading={busy} onClick={() => run(async () => setUrl(await onConnect()))}>
          {busy && <CircleNotch className="icon spin" size={16} weight="bold" aria-hidden />}Connect Telegram
        </button>
      )}
    </div>
  );
}

const COLS = ["Stock", "Tokens", "Paid", "Now", "Change", "Mix"]; // a token can stand for more than one share (Coinbase's share ratio)
/** A rule's picks as target shares (its relative weights, 5 when unset), the way the operator plans buys. */
export const ruleTargets = (rule: RuleDraft) => { const total = rule.picked.reduce((s, t) => s + (rule.weights?.[t] ?? WEIGHT_DEFAULT), 0); return Object.fromEntries(rule.picked.map((t) => [t, (rule.weights?.[t] ?? WEIGHT_DEFAULT) / total])); };
/** Holdings: sort by any column. Paid and now are shown when known. */
export function Holdings({ rows, market, targets, selling, onSelling, sell, title = "Your stocks", titleLink, compact }: { rows: Holding[]; market?: Market[]; targets?: Record<string, number>; selling?: Selling; onSelling?: (what: SellingAction) => Promise<string | void>; sell?: Sell; title?: string; titleLink?: React.ReactNode; compact?: boolean }) {
  const [open, setOpen] = useState<string | null>(null); // the stock whose details are open
  const [mixOpen, setMixOpen] = useState(false);
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 }>({ col: 3, dir: -1 });
  const values = Object.fromEntries(rows.map((h) => [h.ticker, h.now ?? 0]));
  const held = rows.reduce((s, h) => s + (h.now ?? 0), 0);
  const gap = targets ? driftBps(values, targets) / 100 : 0; // the engine's measure, the same as the Bankr skill's
  const table = rows.map((h) => [h.ticker, h.units, h.paid ?? NaN, h.now ?? NaN, h.paid && h.now ? (h.now - h.paid) / h.paid : NaN, held ? (h.now ?? 0) / held : NaN] as const);
  const sorted = [...table].sort((a, b) => {
    const x = a[sort.col], y = b[sort.col];
    if (typeof x === "string") return x.localeCompare(y as string) * sort.dir;
    const nx = Number.isNaN(x as number), ny = Number.isNaN(y as number);
    if (nx || ny) return nx === ny ? 0 : nx ? 1 : -1; // unknown values last, whichever way it is sorted
    return ((x as number) - (y as number)) * sort.dir;
  });
  const by = (col: number) => setSort((s) => ({ col, dir: s.col === col ? ((-s.dir) as 1 | -1) : col === 0 ? 1 : -1 }));
  const money = (n: number) => (Number.isNaN(n) ? "-" : usd(n));
  return (
    <section className="panel" id="stocks" aria-labelledby="holdings-title">
      <div className="panel-head"><h2 className="t-title" id="holdings-title">{title}</h2>{titleLink}{targets && held > 0 && <button className="link-btn" onClick={() => setMixOpen(true)}>{gap < 1 ? "On target" : `${gap.toFixed(0)} points off your mix`}</button>}</div>
      <div className="holdings-table" style={{ overflowX: "auto" }}>
        <table className="table">
          <caption className="sr-only">Your stocks. Choose a column heading to sort.</caption>
          <thead>
            <tr>
              {COLS.map((c, i) => compact && i === 1 ? null : (
                <th key={c} className={i ? "r" : undefined} aria-sort={sort.col === i ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                  <button className="th-btn" onClick={() => by(i)}>
                    {c}
                    {sort.col === i && (sort.dir === 1 ? <CaretUp size={12} weight="bold" aria-hidden /> : <CaretDown size={12} weight="bold" aria-hidden />)}
                  </button>
                </th>
              ))}
              <th aria-hidden />
            </tr>
          </thead>
          <tbody>
            {sorted.map(([t, u, p, n, c, w]) => (
              <tr key={t} className="row-open" onClick={() => setOpen(t)}>
                <td><button className="row-btn" onClick={(e) => { e.stopPropagation(); setOpen(t); }} aria-label={`${shortName(t)}: price chart and details`}><span className="with-token"><TokenIcon ticker={t} size={22} /><span>{shortName(t)}</span></span></button></td>
                {!compact && <td className="r">{u.toFixed(5)}</td>}
                <td className="r">{money(p)}</td>
                <td className="r">{money(n)}</td>
                <td className="r" style={{ color: Number.isNaN(c) ? undefined : c >= 0 ? "var(--success)" : "var(--error)" }}>{Number.isNaN(c) ? "-" : `${c >= 0 ? "+" : "−"}${Math.abs(c * 100).toFixed(2)}%`}</td>
                <td className="r">{Number.isNaN(w) ? "-" : `${(w * 100).toFixed(0)}%`}{targets && <span className="muted"> / {((targets[t] ?? 0) * 100).toFixed(0)}%</span>}</td>
                <td className="r"><CaretRight className="icon row-caret" size={14} aria-hidden /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="assets">
        {sorted.map(([t, , , n, c]) => (
          <li key={t}>
            <button className="asset" onClick={() => setOpen(t)} aria-label={`${shortName(t)}: price chart and details`}>
              <TokenIcon ticker={t} size={32} />
              <span className="asset-name">{shortName(t)}</span>
              <span className="asset-now t-data">{money(n)}</span>
              <span className="asset-change t-data" style={{ color: Number.isNaN(c) ? undefined : c >= 0 ? "var(--success)" : "var(--error)" }}>{Number.isNaN(c) ? "-" : `${c >= 0 ? "+" : "−"}${Math.abs(c * 100).toFixed(2)}%`}</span>
            </button>
          </li>
        ))}
      </ul>
      <StockSheet position={rows.find((h) => h.ticker === open) ?? null} market={market?.find((m) => m.ticker === open)} onClose={() => setOpen(null)} sell={sell} />
      {targets && <MixSheet open={mixOpen} onClose={() => setMixOpen(false)} values={values} targets={targets} selling={selling} onSelling={onSelling} />}
    </section>
  );
}
