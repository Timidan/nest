"use client";

import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Onest } from "next/font/google";
import { Drawer } from "@base-ui/react/drawer";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, LayoutGroup, MotionConfig, animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from "motion/react";
import { ArrowClockwise, ArrowDownLeft, ArrowSquareOut, ArrowsLeftRight, Moon, Sun, CaretRight, ChartPieSlice, Check, House, LinkSimple, ListBullets, PaperPlaneTilt, Plugs, Plus, TrendUp, X, Wallet, LockSimple } from "@phosphor-icons/react";
import { COST, GAIN, HOLDINGS, MARKET, ROWS, RULE, SAMPLE, bought, fullOf, pct, shares, short, signed, signedPct, units, usd, type Holding, type Leg, type Row } from "./data";
import { Connect, Hint, Logo, PayInput, nameOf, useRule, type RuleState } from "./shared";
import { LockupOpening, MARK } from "./marks";
import { AddMoneySheet, PayLinkSheet, SendSheet } from "./money-sheets";
import ms from "./money-sheets.module.css";
import { OnRuleSaved, RuleSheet, type SavedRule } from "./rule-sheet";
import { InstallButton } from "../../pwa";
import { Setup } from "./setup";
import { useWalk } from "./joins";
import { FallingCoins } from "./falling-coins";
import { SplitBar } from "./split-bar";
import { Goo } from "./goo";
import s from "./d4.module.css";
import "./wipe.css";

// "Payment account, live": the same account page as direction 1, but the page shows the product working. A payment
// lands, splits, and each buy flies to its stock while the balances count. In the real app this plays when a payment
// actually arrives; here it plays once for the sample payment, and again from the replay button.
const sans = Onest({ subsets: ["latin"], variable: "--d-sans" });
export const d4Theme = `${sans.variable} ${s.theme}`;
/** The theme classes for anything drawn outside the page (sheets, dialogs): light or dark with the page. */
/** The theme class of the page: sheets render outside it, so they read it from here. */
export const Theme = createContext(d4Theme);

/** An account as these screens show it. Every figure on the account page comes from here. */
export type LiveModel = {
  sample: boolean; // example figures: shows the "Sample account" hint and plays the latest payment on load
  rows: Row[]; // newest first
  holdings: Holding[]; // what the account holds now
  price: (t: string) => number; // a stock's price in dollars; 0 when unknown
  cash: number; // USDC now, at rest
  rule: SavedRule | null; // null: auto-invest is off
  used: number; // dollars invested this week, now
  gain: { usd: number; pct: number } | null; // unrealised gain on what Nest bought; null hides it
  count?: number; // how many rows exist in all, for the "All N" link
  play?: number; // changes when a new payment has just arrived: plays the sequence from the start
  on?: { addMoney?: () => void; send?: () => void; payLink?: () => void; editRule?: () => void; stock?: (t: string) => void; apps?: () => void };
  /** How far the stocks are from the rule's mix, said in the stocks card, and what opens from it. */
  mix?: { label: string; open: () => void }; // given: called instead of opening the sample sheet
  /** How the account page is laid out on a desktop screen: a sidebar, tabs in a top track, or one centred column. */
  desk?: Desk;
  /** Under the page in the real app: its own footer. */
  foot?: React.ReactNode;
  /** The landing's main button in the real app: what it says and does, and the line beside it. */
  cta?: { label: string; onClick: () => void; busy?: boolean; note?: React.ReactNode };
  slots?: { notices?: React.ReactNode; afterRule?: React.ReactNode; stocks?: React.ReactNode; emptyPay?: React.ReactNode; emptyActivity?: React.ReactNode; emptyStocks?: React.ReactNode };
  header?: { right?: React.ReactNode; nav?: React.ReactNode }; // right: null leaves the mark alone, for a page with one job
};
const samplePrice = (t: string) => MARKET.find((m) => m.t === t)?.price ?? 0;
/** The sample account at rest, after its latest payment: holdings and the week's figure include that payment's buys.
 *  Costs grow with each buy's value so every stock's gain reads as it did when the sample was drawn before the payment. */
export const SAMPLE_MODEL: LiveModel = (() => {
  const pay = ROWS[0], leg = (t: string) => pay.buys.find((l) => l.t === t)?.usd ?? 0;
  return {
    sample: true,
    rows: [{ ...pay, state: "Invested" }, ...ROWS.slice(1)], // the page shows it invested once it has played
    holdings: HOLDINGS.map((h) => {
      const was = h.units * samplePrice(h.t), add = leg(h.t);
      return { t: h.t, units: h.units + add / samplePrice(h.t), cost: h.cost && (h.cost * (was + add)) / was };
    }),
    price: samplePrice, cash: pay.cashAfter, rule: RULE, used: RULE.used + bought(pay), gain: { usd: GAIN, pct: (GAIN / COST) * 100 }, count: 31,
  };
})();
export const ModelCtx = createContext<LiveModel>(SAMPLE_MODEL);
export const useModel = () => useContext(ModelCtx);

/** What is being played: the payment (null when there is none with buys), the payment shown before it arrives, the
 *  newest payment to show finished when none plays, and the account at rest with each stock's value before the buys. */
type Pot = { t: string; now: number; before: number; gain?: number | null }; // gain: undefined hides it, null reads "No cost"
type Scene = { pay: Row | null; prev: Row | null; latest: Row | null; cash: number; pots: Pot[]; gain: LiveModel["gain"] };
const paid = (r: Row) => r.kind === "payment" || r.kind === "deposit";
function sceneOf(m: LiveModel): Scene {
  const [latest = null, older = null] = m.rows.filter(paid);
  const pay = latest?.buys.length ? latest : null;
  const leg = (t: string) => (pay?.buys ?? []).reduce((a, l) => a + (l.t === t ? l.usd : 0), 0);
  const pots = m.holdings.map((h) => {
    const now = h.units * m.price(h.t);
    return { t: h.t, now, before: Math.max(0, now - leg(h.t)), gain: h.cost ? ((now - h.cost) / h.cost) * 100 : null };
  });
  return { pay, prev: pay ? older : null, latest, cash: m.cash, pots, gain: m.gain };
}
const SceneCtx = createContext<Scene>(sceneOf(SAMPLE_MODEL));
const useScene = () => useContext(SceneCtx);
/** The USDC balance before the played payment landed (a balance is never below zero). */
const cashBefore = ({ pay, cash }: Scene) => (pay ? Math.max(0, cash - pay.cash + bought(pay)) : cash);
/** A stock's value at a step: before its buy until the buy has flown, then its value now. */
const potAt = (p: Pot, legs: Leg[], step: number) => { const i = legs.findIndex((l) => l.t === p.t); return i < 0 || flown(step, i) ? p.now : p.before; };
/** Opens an outside link in a new tab; the sample's "#tx" stays in place. */
const ext = (href: string) => (href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {});
/** The step at which a payment of n buys is finished and said so, and the step at which the page rests. */
const ends = (n: number) => ({ done: 4 + n, rest: 5 + n });
const money = { style: "currency", currency: "USD" } as const;
const SNAP = { type: "spring", stiffness: 420, damping: 32 } as const;
const PRESS = { scale: 0.96 };
/** A short buzz on phones that allow it (Android Chrome, after a touch); elsewhere nothing happens. */
const buzz = (pattern: number | number[]) => { try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(pattern); } catch { /* not allowed here */ } };

// The moments of one payment of n buys. 0 before it lands · 1 landed · 2 split · 3… each buy shows, then flies ·
// 3+n all bought · 4+n done, said in a heads-up · 5+n at rest.
const times = (n: number) => { const t = [900, 2200, 3100]; for (let i = 0; i < n; i++) t.push(4100 + i * 1000); t.push(3900 + n * 1000, 7400 + n * 1000); return t; };
/** `auto`: play once on load (the sample). Otherwise start at rest and play only on replay or when `play` changes. */
function useSequence(n: number, auto = true, play?: number) {
  const still = useReducedMotion();
  const [step, setStep] = useState(auto ? 0 : ends(n).rest);
  const [run, setRun] = useState(auto ? 1 : 0);
  const replay = () => { setStep(0); setRun((r) => r + 1); };
  const heard = useRef(play);
  useEffect(() => { if (play !== heard.current) { heard.current = play; replay(); } }, [play]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const { done, rest } = ends(n);
    if (!run || still) { setStep(rest); return; } // at rest until played; with motion off the page simply shows the finished state
    const ids = times(n).map((ms, i) => setTimeout(() => { setStep(i + 1); if (i === 0) buzz(12); if (i + 1 === done) buzz([12, 50, 12]); }, ms));
    return () => ids.forEach(clearTimeout);
  }, [run, still, n]);
  return { step, played: run > 0, replay, run, stop: () => setRun(0) };
}
/** A replay's first pose: the landing's figures jump back to zero instead of rolling down, which would read as money leaving. */
const Cut = createContext(false);
/** The scroll study skipped beats or went back: what waits for a buy to land shows at once. */
const Skip = createContext(false);
function Fig(p: React.ComponentProps<typeof NumberFlow>) { return <NumberFlow {...p} animated={!useContext(Cut) && p.animated !== false} />; }
const LAND = 560; // how long a buy is in the air
/** `step`, heard late: what changes when a buy lands (the stock's value, its ring, the weekly meter) waits out the flight. A replay resets at once. */
function useLanded(step: number) {
  const still = useReducedMotion(), cut = useContext(Skip);
  const [seen, setSeen] = useState(step);
  useEffect(() => {
    if (step <= seen || still || cut) { setSeen(step); return; }
    const t = setTimeout(() => setSeen(step), LAND);
    return () => clearTimeout(t);
  }, [step, still]); // eslint-disable-line react-hooks/exhaustive-deps
  return Math.min(seen, step);
}
// Where a buy's amount leaves from (its last place in the payment card) and the stock it lands on.
// The amount pops in with a scale, so its own box is not a fair reading: its size is taken unscaled and its place from the slot it sits in.
type Anchors = React.RefObject<{ size: Record<string, { w: number; h: number }>; slot: HTMLElement | null; pot: Record<string, HTMLElement | null>; from?: HTMLElement | null; amount?: HTMLElement | null }>;
const useAnchors = (): Anchors => useRef({ size: {}, slot: null, pot: {} });

/** The landing's hand-off: the amount typed in the try card leaves it and lands on the payment it becomes. It is in the
 * air during the payment's first beat, and the payment's own amount appears as it lands. */
function HandOff({ text, anchors }: { text: string; anchors: Anchors }) {
  const ref = useRef<HTMLElement>(null);
  const [path, setPath] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  useLayoutEffect(() => {
    const a = anchors.current.from?.getBoundingClientRect(), b = anchors.current.amount?.getBoundingClientRect(), w = ref.current?.offsetWidth ?? 0, h = ref.current?.offsetHeight ?? 0;
    if (!a || !b || !w) return;
    const x = a.left, y = a.top + (a.height - h) / 2;
    setPath({ x, y, dx: b.right - w - x, dy: b.top + (b.height - h) / 2 - y });
  }, [anchors]);
  const peak = path ? Math.min(0, path.dy) - 56 : 0;
  return (
    <motion.b ref={ref} className={`${s.amt} ${s.fly} ${s.handoff}`} aria-hidden style={{ left: path?.x ?? 0, top: path?.y ?? 0, borderRadius: 13, visibility: path ? "visible" : "hidden" }}
      initial={{ x: 0, y: 0, scale: 1 }} animate={path ? { x: path.dx, y: [0, peak, path.dy], scale: [1, 1.12, 1] } : undefined}
      transition={{ delay: 0.12, duration: 0.6, x: { delay: 0.12, duration: 0.6, ease: [0.35, 0, 0.65, 1] }, y: { delay: 0.12, duration: 0.6, times: [0, 0.42, 1], ease: ["easeOut", "easeIn"] }, scale: { delay: 0.12, duration: 0.6, times: [0, 0.42, 1] } }}>
      {text}
    </motion.b>
  );
}

/** One buy in the air: the amount is tossed up a little, then falls onto its stock. An arc, not a straight line. */
function Flight({ t, text, anchors }: { t: string; text: string; anchors: Anchors }) {
  const [path, setPath] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  useLayoutEffect(() => {
    const size = anchors.current.size[t], slot = anchors.current.slot?.getBoundingClientRect(), pot = anchors.current.pot[t]?.getBoundingClientRect();
    if (!size || !slot || !pot) return;
    const x = slot.right - 7 - size.w, y = slot.top + (slot.height - size.h) / 2; // the amount sits at the right end of its chip
    setPath({ x, y, dx: pot.right + 14 - size.w - x, dy: pot.top - 6 - y });
  }, [t, anchors]);
  if (!path) return null;
  const peak = Math.min(0, path.dy) - 64;
  return (
    <motion.b className={`${s.amt} ${s.fly}`} style={{ left: path.x, top: path.y, borderRadius: 11 }} initial={{ x: 0, y: 0, scale: 1 }}
      animate={{ x: path.dx, y: [0, peak, path.dy], scale: [1, 1.22, 1] }}
      transition={{ duration: LAND / 1000, x: { duration: LAND / 1000, ease: [0.35, 0, 0.65, 1] }, y: { duration: LAND / 1000, times: [0, 0.42, 1], ease: ["easeOut", "easeIn"] }, scale: { duration: LAND / 1000, times: [0, 0.42, 1] } }}>
      {text}
    </motion.b>
  );
}
function Flights({ step, anchors }: { step: number; anchors: Anchors }) {
  const at = useLanded(step), legs = useScene().pay?.buys ?? [];
  return <>{legs.map((l, i) => flown(step, i) && !flown(at, i) && <Flight key={l.t} t={l.t} text={`+${usd(l.usd, 0)}`} anchors={anchors} />)}</>;
}
const flown = (step: number, i: number) => step >= 4 + i; // buy i has left for its stock (or, with a landed step, reached it)
const spent = (step: number, legs: Leg[]) => legs.reduce((a, l, i) => a + (flown(step, i) ? l.usd : 0), 0);

/** The mark, enlarged and close to the ground's own tone, behind the top of the page. It fades out before the lists. */
export function Backdrop() {
  const mark = MARK;
  return <svg className={s.backdrop} viewBox={mark.crop ?? "8 8 84 84"} preserveAspectRatio="xMidYMin slice" aria-hidden><path d={mark.kept} /><path d={mark.invested} /></svg>;
}

/** A check that draws itself: the ring, then the tick. With motion off it is simply there. */
function Drawn({ size = 15 }: { size?: number }) {
  return <svg className={s.drawn} width={size} height={size} viewBox="0 0 20 20" aria-hidden><circle cx="10" cy="10" r="8.5" /><path d="M6 10.4l2.7 2.7 5.5-5.5" /></svg>;
}

/** A row that slides left under the thumb to show what can be done with it, and springs back. */
const REVEAL = 152;
function Swipe({ children, onDetails, link }: { children: (back: MotionValue<number>, fade: MotionValue<number>) => React.ReactNode; onDetails: () => void; link?: string }) {
  const x = useMotionValue(0);
  const back = useTransform(x, (v) => -v), fade = useTransform(x, [-70, 0], [0, 1]); // what stays in place, and how the amount leaves
  const [open, setOpen] = useState(false);
  const settle = (to: boolean) => { setOpen(to); animate(x, to ? -REVEAL : 0, SNAP); };
  return (
    <div className={s.swipe}>
      <div className={s.swipeActs}>
        <button tabIndex={open ? 0 : -1} onClick={() => { settle(false); onDetails(); }}>Details</button>
        {link && <a tabIndex={open ? 0 : -1} href={link} {...ext(link)} onClick={() => settle(false)}>Basescan</a>}
      </div>
      <motion.div className={s.swipeFace} style={{ x }} drag="x" dragDirectionLock dragConstraints={{ left: -REVEAL, right: 0 }} dragElastic={0.06}
        onDragEnd={(_, i) => settle(i.offset.x < -44 || i.velocity.x < -260 ? true : i.offset.x > 24 ? false : open)}
        onClickCapture={(e) => { if (Math.abs(x.get()) > 4) { e.stopPropagation(); settle(false); } }}>
        {children(back, fade)}
      </motion.div>
    </div>
  );
}

const TINTS = [["#ffe9d1", "#8a4300"], ["#dcecff", "#0b4a8f"], ["#e8e3ff", "#4a2fb3"], ["#dff5e6", "#0a6b3d"]];
function Avatar({ row, size = 40 }: { row: Row; size?: number }) {
  if (row.kind === "agent") return <span className={s.avatar} style={{ width: size, height: size }}><Logo t="BANKR" size={size} /></span>;
  const Icon = row.kind === "rebalance" ? ArrowsLeftRight : row.kind === "sale" ? TrendUp : row.kind === "sent" ? PaperPlaneTilt : row.kind === "deposit" ? Plus
    : row.title.startsWith("0x") ? Wallet : row.via === "Private link" ? LockSimple : null; // a wallet address or a private link is not a name: no initials
  const [bg, fg] = TINTS[(row.title.charCodeAt(0) + row.title.length) % TINTS.length];
  return (
    <span className={s.avatar} style={Icon ? { width: size, height: size } : { width: size, height: size, background: bg, color: fg }} aria-hidden>
      {Icon ? <Icon size={size * 0.45} /> : row.title.split(/[\s&]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("")}
    </span>
  );
}

/** One message at a time drops from the top as a pill, opens to say what happened, then tucks back up. */
type Note = { id: string; icon: React.ReactNode; title: string; detail: string };
function HeadsUp({ note }: { note: Note | null }) {
  const [open, setOpen] = useState(false);
  const id = note?.id;
  useEffect(() => { // the pill lands first and opens a beat later, so the eye finds it before it reads it
    setOpen(false);
    if (!id) return;
    const t = setTimeout(() => setOpen(true), 220);
    return () => clearTimeout(t);
  }, [id]);
  return (
    <div className={s.headsHost} aria-live="polite">
      <AnimatePresence>
        {note && (
          <motion.div key={note.id} layout className={s.heads} style={{ borderRadius: 26 }} transition={SNAP}
            initial={{ y: -80, scaleX: 0.7, scaleY: 0.85 }} animate={{ y: 0, scaleX: 1, scaleY: 1 }} exit={{ y: -90, scaleX: 0.8, opacity: 0, transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}>
            <motion.span layout="position" transition={SNAP} className={s.headsIcon}>{note.icon}</motion.span>
            <AnimatePresence initial={false}>
              {open && (
                <motion.span className={s.headsText} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.08, duration: 0.2 } }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                  <b>{note.title}</b><span>{note.detail}</span>
                </motion.span>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The landing's story view: every figure in the first row is a sample, and the cards say so. */
const Sampled = createContext(false);
const SAMPLE_TAG = "Sample payment · no money moves";

function Hero({ step, onSheet }: { step: number; onSheet: () => void }) {
  const sc = useScene(), { on } = useModel(), { pay } = sc, legs = pay?.buys ?? [], sampled = useContext(Sampled);
  const mark = MARK;
  const theme = useContext(Theme);
  const [sheet, setSheet] = useState<"add" | "send" | "link" | null>(null);
  const dismiss = () => setSheet(null);
  const show = (k: "add" | "send" | "link", call?: () => void) => () => (call ? call() : setSheet(k)); // the app's own action, else the sample sheet
  const cash = !pay || step >= ends(legs.length).rest ? sc.cash : cashBefore(sc) + (step >= 1 ? pay.cash : 0) - spent(step, legs);
  const stocks = sc.pots.reduce((a, p) => a + potAt(p, legs, step), 0);
  return (
    <section className={s.hero} aria-label="Your account">
      <svg className={s.heroArt} viewBox={mark.crop ?? "8 8 84 84"} preserveAspectRatio="xMidYMid slice" aria-hidden><path d={mark.kept} /><path d={mark.invested} /></svg>
      <p className={s.heroLabel}>{sampled ? <span>Sample balance</span> : <Hint label="USDC in your wallet on Base. Yours to send or spend at any time.">Available</Hint>}<span><Logo t="USDC" size={18} />USDC on Base</span></p>
      <p className={s.heroFigure}><Fig value={cash} locales="en-US" format={money} /></p>
      <p className={s.heroSub}>Total <Fig value={cash + stocks} locales="en-US" format={money} />{sc.gain && <> · <button className={s.heroLink} onClick={onSheet}>{signed(sc.gain.usd)} ({signedPct(sc.gain.pct)})</button></>}</p>
      <div className={`${s.heroActions} ${ms.pills}`}>
        <motion.button type="button" aria-haspopup="dialog" onClick={show("add", on?.addMoney)} whileTap={PRESS} className={`${s.pill} ${s.pillMain}`}><Plus size={18} weight="bold" aria-hidden />Add money</motion.button>
        <motion.button type="button" aria-haspopup="dialog" onClick={show("send", on?.send)} whileTap={PRESS} className={s.pill}><PaperPlaneTilt size={18} aria-hidden />Send</motion.button>
        <motion.button type="button" aria-haspopup="dialog" onClick={show("link", on?.payLink)} whileTap={PRESS} className={s.pill}><LinkSimple size={18} aria-hidden />Pay link</motion.button>
      </div>
      <AddMoneySheet open={sheet === "add"} onClose={dismiss} theme={theme} />
      <SendSheet open={sheet === "send"} onClose={dismiss} theme={theme} />
      <PayLinkSheet open={sheet === "link"} onClose={dismiss} theme={theme} />
    </section>
  );
}

/** The latest payment, drawn as what happened to it: the amount, the split, then each buy leaving for its stock. */
function Live({ step, played, replay, onOpen, anchors, hold, rows }: { step: number; played: boolean; replay: () => void; onOpen: (r: Row) => void; anchors: Anchors; hold?: boolean; rows?: React.ReactNode }) {
  const at = useLanded(step); // the next buy is shown only once the one before it has landed
  const { pay, prev, latest } = useScene(), { slots } = useModel(), end = ends(pay?.buys.length ?? 0), sampled = useContext(Sampled);
  const ease = sampled ? { layout: { duration: 0.2, ease: [0.2, 0, 0, 1] as const } } : undefined; // the sample's bar follows a change in a short ease
  const row = pay ? (step === 0 && prev ? prev : pay) : latest; // with nothing to play, the newest payment shows finished
  const live = !!pay && (step > 0 || !prev); // the earlier payment is shown finished; the new one follows the sequence
  const split = !live || step >= 2, done = !live || step >= end.done;
  const invested = row ? bought(row) : 0, kept = row ? row.cash - invested : 0, legs = row?.buys ?? [];
  const when = live && played ? (step === 0 ? "on its way" : "just now") : row?.date; // a payment at rest is never "just now"
  const scale = 100 / Math.max(kept + legs.reduce((a, l) => a + l.usd, 0), 1e-9);
  return (
    <section className={s.card} aria-labelledby="d-live">
      {sampled && <p className={s.cardTag}>{SAMPLE_TAG}</p>}
      <div className={s.cardHead}>
        <h2 id="d-live">Latest payment</h2>
        {pay && <motion.button whileTap="tap" variants={{ tap: { scale: 0.9 } }} className={s.iconBtn} onClick={replay} aria-label="Play the payment again" title="Play again"><motion.span variants={{ tap: { rotate: -90 } }} style={{ display: "grid" }}><ArrowClockwise size={17} aria-hidden /></motion.span></motion.button>}
      </div>
      {!row ? slots?.emptyPay : <>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={row.id} className={s.payHead} initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10, transition: { duration: 0.14 } }} transition={SNAP}>
          <Avatar row={row} size={44} />
          <span className={s.payWho}><b>{row.title}</b><small>{sampled && !(live && played) ? row.via : <>{row.via && <>{row.via} · </>}{when}</>}</small></span>
          <span className={s.payAmt}>
            <b ref={(el) => { anchors.current.amount = el; }} data-held={hold && live && step === 0 ? "" : undefined}><Fig value={row.cash} locales="en-US" format={{ ...money, signDisplay: "always" }} /></b>
            {sampled ? <small data-state={done ? "Invested" : "Investing"}>{done ? "Would invest" : step >= 3 ? "Buying" : step >= 1 ? "Splitting" : "Not landed yet"}</small>
              : <small data-state={done ? row.state : "Investing"}>{done && <Drawn key={row.id} />}{done ? row.state : step >= 3 ? "Buying" : step >= 1 ? "Splitting" : "Not landed yet"}</small>}
          </span>
        </motion.div>
      </AnimatePresence>
      <div className={s.split} role="img" aria-label={`Kept ${usd(kept)}, invested ${usd(invested)}`}>
        <div className={s.track}>{/* shares of the bar: grow factors that add up to less than 1 would leave it part empty */}
          <motion.i className={s.kept} style={{ flexGrow: kept * scale, originX: 0 }} layout={sampled || undefined} initial={false} animate={{ scaleX: split ? 1 : 0 }} transition={{ ...SNAP, stiffness: 180, damping: 24, ...ease }} />
          {legs.map((l, i) => <motion.i key={l.t} className={s.leg} style={{ flexGrow: l.usd * scale, originX: 0 }} layout={sampled || undefined} initial={false} animate={{ scaleX: split ? 1 : 0 }} transition={{ ...SNAP, stiffness: 260, damping: 20, delay: split && live ? 0.28 + i * 0.07 : 0, ...ease }} />)}
        </div>
        <div className={s.splitNums}>
          <span><small>Kept</small><b><Logo t="USDC" size={16} /><Fig value={split ? kept : 0} locales="en-US" format={money} /></b></span>
          <span><small>{sampled ? "Would buy" : row && row.state !== "Invested" && legs.length ? "To invest" : "Invested"}</small><b className={s.inv}><Fig value={split ? invested : 0} locales="en-US" format={money} /></b></span>
        </div>
      </div>
      {rows}
      {legs.length > 0 && ( // desktop only: what the payment bought, each line arriving as its buy lands
        <ul className={s.buys} aria-label="What it bought">
          {legs.map((l, i) => (
            <li key={l.t} data-on={!live || done || at >= 4 + i || undefined}>
              <Logo t={l.t} size={22} /><span>{nameOf(l.t)}</span>
              <small>{l.units > 0 ? `${units(l.units)} ${l.t}c` : row?.state === "Invested" ? "" : "To buy"}</small>
              <b>{usd(l.usd)}</b>
            </li>
          ))}
        </ul>
      )}
      <div className={s.lane}>
        {live && !done ? <span className={s.laneWord}>{step >= 3 ? `Buying ${Math.min(step - 2, legs.length)} of ${legs.length}` : ""}</span>
          : <button className={s.laneBtn} onClick={() => onOpen(row)}><span className={s.laneCount}>{row.state === "Invested" && !sampled ? `${legs.length} ${legs.length === 1 ? "buy" : "buys"}` : legs.length ? `${legs.length} to buy` : "Details"}</span><span className={s.laneDetails}>Details</span><CaretRight size={13} aria-hidden /></button>}
        <span className={s.laneSlot} ref={(el) => { anchors.current.slot = el; }}>
          {live && legs.map((l, i) => step === 3 + i && at >= 3 + i && (
            <motion.span key={l.t} className={s.chip} initial={{ scale: 0.4, opacity: 0, y: -10 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={SNAP}>
              <Logo t={l.t} size={20} />{nameOf(l.t)}
              {/* only the amount goes on to the stock, at the size it lands in */}
              <b className={s.amt} ref={(el) => { if (el) anchors.current.size[l.t] = { w: el.offsetWidth, h: el.offsetHeight }; }}>+{usd(l.usd, 0)}</b>
            </motion.span>
          ))}
          {(done || !live) && (
            <span className={s.laneLogos} data-fan={live && step === end.done ? "" : undefined} style={{ "--n": legs.length } as React.CSSProperties}>
              {legs.map((l, i) => <Hint plain key={l.t} className={s.fan} style={{ "--i": i } as React.CSSProperties} label={<>{nameOf(l.t)}: {usd(l.usd)}</>}><Logo t={l.t} size={22} /></Hint>)}
            </span>
          )}
        </span>
      </div>
      </>}
    </section>
  );
}

/** A stock in the row. On a real account it opens that stock's own sheet. */
function Pot({ open, label, children }: { open?: () => void; label: string; children: React.ReactNode }) {
  return open ? <button type="button" className={s.potBtn} onClick={open} aria-label={label}>{children}</button> : <>{children}</>;
}

/** Your stocks as a row: each ring is the stock's share of the portfolio. A buy lands here and the figure counts up. */
function Stocks({ step, anchors }: { step: number; anchors: Anchors }) {
  const at = useLanded(step); // values and rings move when the amount arrives
  const { on, mix, slots } = useModel();
  const { pay, pots } = useScene(), legs = pay?.buys ?? [], end = ends(legs.length), sampled = useContext(Sampled);
  const total = pots.reduce((a, p) => a + potAt(p, legs, at), 0), R = 21, C = 2 * Math.PI * R;
  return (
    <section className={on?.apps ? `${s.card} ${s.cut}` : s.card} aria-labelledby="d-stocks">
      {sampled && <p className={s.cardTag}>{SAMPLE_TAG}</p>}
      {on?.apps && <button type="button" className={s.cutBtn} aria-label="Connected apps" aria-haspopup="dialog" onClick={on.apps}><Plugs size={18} weight="bold" aria-hidden /></button>}
      <div className={s.cardHead}><h2 id="d-stocks">Your stocks</h2>{mix && <button type="button" className={s.mixLink} onClick={mix.open}>{mix.label}</button>}<span className={s.cardNum}><Fig value={total} locales="en-US" format={money} /></span></div>
      {!pots.length && slots?.emptyStocks}
      <ul className={s.pots} hidden={!pots.length} style={{ "--n": Math.min(Math.max(pots.length, 1), 5) } as React.CSSProperties}>
        {pots.map((h) => {
          const i = legs.findIndex((l) => l.t === h.t), landed = i >= 0 && flown(at, i), now = potAt(h, legs, at), g = h.gain;
          return (
            <li key={h.t}>
              <Pot open={on?.stock ? () => on.stock!(h.t) : undefined} label={`${fullOf(h.t)}: price and details`}>
              <motion.span className={s.pot} ref={(el) => { anchors.current.pot[h.t] = el; }} animate={landed ? { scaleX: [1, 1.12, 0.97, 1], scaleY: [1, 0.9, 1.04, 1] } : { scaleX: 1, scaleY: 1 }} transition={{ duration: 0.5, times: [0, 0.3, 0.65, 1] }}>
                <svg viewBox="0 0 48 48" aria-hidden><circle cx="24" cy="24" r={R} className={s.ringBg} /><circle cx="24" cy="24" r={R} className={s.ring} strokeDasharray={C} style={{ strokeDashoffset: C * (1 - (total ? now / total : 0)) }} /></svg>
                <Logo t={h.t} size={30} />
                <AnimatePresence>
                  {landed && step < end.rest && <motion.b key="tag" className={`${s.amt} ${s.tag}`} style={{ borderRadius: 11 }} initial={false} exit={{ opacity: 0, y: -6, transition: { duration: 0.25 } }}>+{usd(legs[i].usd, 0)}</motion.b>}
                </AnimatePresence>
              </motion.span>
              <span className={s.potName} title={fullOf(h.t)}>{nameOf(h.t)}</span>
              <span className={s.potNum}><Fig value={now} locales="en-US" format={{ ...money, maximumFractionDigits: now < 100 && now % 1 ? 2 : 0 }} /></span>
              {g != null && <span className={s.potGain} data-up={(g ?? 0) > 0 || undefined} data-down={(g ?? 0) < 0 || undefined}>{signedPct(g)}</span>}
              </Pot>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RuleCard({ step, rule, edit }: { step: number; rule: SavedRule | null; edit: () => void }) {
  const at = useLanded(step), { pay } = useScene(), model = useModel(), legs = pay?.buys ?? [];
  // the meter counts up as the played payment's buys land, from the week before it to the week now
  const used = legs.every((_, i) => flown(at, i)) ? model.used : Math.max(0, model.used - bought(pay!)) + spent(at, legs);
  if (!rule) return (
    <section className={s.card} aria-labelledby="d-rule">
      <div className={s.cardHead}><h2 id="d-rule">Auto-invest <span className={s.off}>Off</span></h2><motion.button whileTap={PRESS} className={s.ghost} aria-haspopup="dialog" onClick={edit}>Set your rule</motion.button></div>
    </section>
  );
  const parts = shares(rule.weights);
  return (
    <section className={s.card} aria-labelledby="d-rule">
      <div className={s.cardHead}><h2 id="d-rule">Auto-invest <span className={s.on}>On</span></h2><motion.button whileTap={PRESS} className={s.ghost} aria-haspopup="dialog" onClick={edit}>Edit rule</motion.button></div>
      <div className={s.ruleRow}>
        <span className={s.ruleBig}><b>{rule.keep}%</b> kept</span>
        <span className={s.ruleBig}><b className={s.inv}>{100 - rule.keep}%</b> into <span className={s.ruleLogos} style={{ flexWrap: "wrap" }}>{parts.map((p) => <Hint plain key={p.t} label={<>{fullOf(p.t)}: {pct(p.share, 0)} of the invested share</>}><Logo t={p.t} size={22} /></Hint>)}</span></span>
      </div>
      <div className={s.week}>
        <span><Hint label="The most Nest may invest in a week. Coinbase's spend permission enforces it on Base.">This week</Hint><b><Fig value={used} locales="en-US" format={{ ...money, maximumFractionDigits: 0 }} /> of {usd(rule.limit, 0)}</b></span>
        <span className={s.meter} aria-hidden><motion.i style={{ originX: 0 }} initial={false} animate={{ scaleX: Math.min(1, used / rule.limit) }} transition={SNAP} /></span>
      </div>
    </section>
  );
}

function Activity({ step, onOpen, onAll }: { step: number; onOpen: (r: Row) => void; onAll: () => void }) {
  const { rows: all, count, sample, slots } = useModel(), { pay } = useScene(), done = ends(pay?.buys.length ?? 0).done;
  const rows = step >= 1 || !pay ? all : all.filter((r) => r !== pay); // the played payment joins the list when it lands
  return (
    <section className={`${s.card} ${s.activity}`} aria-labelledby="d-act">
      <div className={s.cardHead}><h2 id="d-act">Activity</h2>{!!count && <a className={s.more} href="#all" onClick={(e) => { e.preventDefault(); onAll(); }}>All {count}</a>}</div>
      {!rows.length ? slots?.emptyActivity : <ul className={s.rows}>
        <AnimatePresence initial={false}>
          {rows.map((r) => {
            const state = r === pay && step < done ? "Investing" : r.state, inv = bought(r);
            return (
              <motion.li key={r.id} layout transition={SNAP} initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }}>
                <Swipe onDetails={() => onOpen(r)} link={r.link ?? (sample ? "#tx" : undefined)}>{(back, fade) => (
                <motion.button whileTap={{ scale: 0.985 }} className={s.row} onClick={() => onOpen(r)}>
                  <motion.span className={s.rowStay} style={{ x: back }}><Avatar row={r} /></motion.span>
                  <motion.span className={s.rowMain} style={{ x: back }}><b>{r.title}</b><small><i data-state={state}>{state}</i>{inv > 0 && r.kind !== "sale" ? <> · {usd(inv)} into {r.buys.length === 1 ? nameOf(r.buys[0].t) : `${r.buys.length} stocks`}</> : r.line && <> · {r.line}</>}</small></motion.span>
                  <motion.span className={s.rowAmt} style={{ opacity: fade }} data-in={r.cash > 0 || undefined}>{r.kind === "rebalance" ? "" : r.kind === "agent" ? usd(inv) : signed(r.cash)}<small>{r.date}</small></motion.span>
                </motion.button>
                )}</Swipe>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>}
    </section>
  );
}

/** Details as a sheet from the bottom: the steps of the payment tick off in order. */
function Details({ row, step, onClose }: { row: Row | null; step: number; onClose: () => void }) {
  const { pay } = useScene(), { price, sample } = useModel(), theme = useContext(Theme);
  const live = !!pay && row?.id === pay.id, link = row?.link ?? (sample ? "#tx" : undefined);
  return (
    <Drawer.Root open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Drawer.Portal>
        <Drawer.Backdrop className={s.scrim} />
        <Drawer.Viewport className={s.sheetView}>
          <Drawer.Popup className={`${theme} ${s.sheet}`}>
            <div className={s.grab} aria-hidden />
            {row && <>
              <div className={s.sheetHead}>
                <Avatar row={row} size={44} />
                <Drawer.Title className={s.sheetTitle}>{row.title}<small>{row.when ?? `${row.date} 2026, ${row.time} UTC`}{row.via ? ` · ${row.via}` : ""}</small></Drawer.Title>
                <Drawer.Close className={s.iconBtn} aria-label="Close"><X size={18} aria-hidden /></Drawer.Close>
              </div>
              {(row.cash !== 0 || row.buys.length > 0) && <p className={s.sheetAmt}>{row.cash ? signed(row.cash) : usd(bought(row))}</p>}
              <ol className={s.steps}>
                {row.steps ? row.steps.map((st, i) => (
                  <li key={i} data-done={st.state === "done" || undefined}>
                    <span className={s.tick}><Check size={12} weight="bold" aria-hidden /></span>
                    <span>{st.label}{st.detail && <small>{st.detail}</small>}</span>
                    <b>{st.state === "skipped" ? "Skipped" : st.link && <a href={st.link} {...ext(st.link)}>Basescan</a>}</b>
                  </li>
                )) : <>
                {(row.kind === "payment" || row.kind === "deposit") && <li data-done><span className={s.tick}><Check size={12} weight="bold" aria-hidden /></span><span>Landed in your wallet</span><b>{usd(row.cash)}</b></li>}
                {(row.kind === "payment" || row.kind === "deposit") && <li data-done={!live || step >= 2 || undefined}><span className={s.tick}><Check size={12} weight="bold" aria-hidden /></span><span>Kept as USDC</span><b>{usd(row.cash - bought(row))}</b></li>}
                {row.sold && <li data-done><span className={s.tick}><Check size={12} weight="bold" aria-hidden /></span><span><Logo t={row.sold.t} size={18} />Sold {nameOf(row.sold.t)}<small>{units(row.sold.units)} at {usd(price(row.sold.t))}</small></span><b>{usd(row.sold.usd)}</b></li>}
                {row.buys.map((l, i) => (
                  <li key={l.t} data-done={!live || flown(step, i) || undefined}>
                    <span className={s.tick}><Check size={12} weight="bold" aria-hidden /></span>
                    <span><Logo t={l.t} size={18} />Bought {nameOf(l.t)}<small>{units(l.units)} at {usd(price(l.t))}</small></span><b>{usd(l.usd)}</b>
                  </li>
                ))}
                {row.kind === "sent" && <li data-done><span className={s.tick}><Check size={12} weight="bold" aria-hidden /></span><span>Sent as USDC</span><b>{usd(-row.cash)}</b></li>}
                </>}
              </ol>
              {row.note && <p className={s.sheetNote}>{row.note}</p>}
              <dl className={s.checks}>
                {row.premium !== undefined && <div><dt><Hint label="Each buy and sale is held to the Chainlink price. Nest's contract refuses a buy more than 3% above it.">Price check</Hint></dt><dd>{pct(row.premium, 2)} from Chainlink</dd></div>}
                {/* said only where a trade went through */ (row.state === "Invested" && row.buys.length > 0 || row.state === "Sold" || row.state === "Rebalanced") && <div><dt>Network fee</dt><dd>{row.kind === "agent" ? "Paid by Bankr" : "Paid by Nest"}</dd></div>}
              </dl>
              {row.retry && <motion.button whileTap={PRESS} className={s.ghost} style={{ justifySelf: "start" }} onClick={row.retry}>Try again</motion.button>}
              {link && <a className={s.sheetLink} href={link} {...ext(link)}>View on Basescan <ArrowSquareOut size={14} aria-hidden /></a>}
            </>}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

const TABS = [["home", "Home", House], ["activity", "Activity", ListBullets], ["stocks", "Stocks", ChartPieSlice]] as const;
const DESKS = ["side", "top", "column"] as const;
export type Desk = (typeof DESKS)[number];
type Tab = (typeof TABS)[number][0];

/** The lockup in the header. Once per visit its corner lifts off and settles (?opening asks for it again); the name never leaves. */
function HeaderBrand({ dark }: { dark: boolean }) {
  const [play, setPlay] = useState(0);
  useEffect(() => {
    try {
      if (sessionStorage.getItem("nest.opening") && !location.search.includes("opening")) return;
      sessionStorage.setItem("nest.opening", "1");
    } catch { /* the browser blocks storage: it plays on every page */ }
    setPlay(1);
  }, []);
  return <LockupOpening accent height={22} tone={dark ? "onDark" : "colour"} play={play} />;
}

function Header({ landing, dark, flip }: { landing?: boolean; dark: boolean; flip: (e: React.MouseEvent) => void }) {
  const theme = useContext(Theme), { sample, header } = useModel(), own = header?.right === undefined; // the app's own right side replaces the sample's
  return (
    <header className={s.header}>
      <HeaderBrand dark={dark} />
      <nav aria-label="Main" className={s.nav}>
        {header?.nav ?? (landing ? <><a href="#how">How it works</a><a href="#stocks">Stocks</a><a href="#safety">Safety</a></> : <><a href="#home" aria-current="page">Home</a><a href="#portfolio">Portfolio</a><a href="#links">Pay links</a></>)}
      </nav>
      <div className={s.headerRight}>
        {own && !landing && sample && <Hint label="A sample account with example figures. Connect a wallet to see your own."><span className={s.sample}>Sample account</span></Hint>}
        {own && <InstallButton className={s.ghost} />}
        {header?.right !== null && <motion.button whileTap={PRESS} className={s.iconBtn} onClick={flip} aria-label={dark ? "Use the light theme" : "Use the dark theme"} title={dark ? "Light" : "Dark"}>{dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}</motion.button>}
        {own ? <Connect theme={theme} className={s.connect}>{landing && <Goo />}Connect wallet</Connect> : header?.right}
      </div>
    </header>
  );
}

function notes(step: number, pay: Row | null, sampled?: boolean): Note | null {
  // "Invested" only once it is: a payment still waiting has planned buys, not made ones.
  if (!pay) return null;
  if (step === 1 || step === 2) return { id: "in", icon: <ArrowDownLeft size={18} weight="bold" aria-hidden />, title: `${pay.title} paid you`, detail: signed(pay.cash) };
  if (step === ends(pay.buys.length).done && pay.buys.length && (sampled || pay.state === "Invested")) return { id: "done", icon: <Check size={18} weight="bold" aria-hidden />, title: `${sampled ? "Would buy" : "Invested"} ${usd(bought(pay), 0)}`, detail: `${pay.buys.length} ${pay.buys.length === 1 ? "stock" : "stocks"}, in your wallet` };
  return null;
}

function AppHome() {
  const model = useModel(), { on, slots } = model;
  const scene = useMemo(() => sceneOf(model), [model]), n = scene.pay?.buys.length ?? 0;
  const { step, played, replay } = useSequence(n, model.sample && n > 0, model.play);
  const anchors = useAnchors();
  const [tab, setTab] = useState<Tab>("home");
  const [dir, setDir] = useState(0); // which side the next tab comes in from
  const [open, setOpen] = useState<Row | null>(null);
  const [saved, setSaved] = useState<SavedRule | null>(null); // a rule saved in the sample sheet
  const [editing, setEditing] = useState(false);
  const theme = useContext(Theme);
  const [desk, setDesk] = useState<Desk>(model.desk ?? "side");
  useEffect(() => { // ?desk= shows another desktop layout, for comparing them
    const q = new URLSearchParams(location.search).get("desk") as Desk | null;
    if (q && DESKS.includes(q)) setDesk(q);
  }, []);
  const go = (t: Tab) => { if (t === tab) return; setDir(TABS.findIndex((x) => x[0] === t) > TABS.findIndex((x) => x[0] === tab) ? 1 : -1); setTab(t); scrollTo({ top: 0 }); buzz(8); };
  return (
    <SceneCtx.Provider value={scene}>
    <LayoutGroup>
      <HeadsUp note={notes(step, scene.pay)} />
      <Flights step={step} anchors={anchors} />
      <main className={s.main} id="content" tabIndex={-1} data-tab={tab} data-desk={desk}>
        <nav className={s.deskNav} aria-label="Sections">
          {TABS.map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => go(id)}><Icon size={19} weight={tab === id ? "fill" : "regular"} aria-hidden />{label}</button>
          ))}
        </nav>
        <div className={s.board} key={tab} style={{ "--from": `${dir * 22}px` } as React.CSSProperties}>
          {slots?.notices && <div className={s.notices}>{slots.notices}</div>}
          <div className={s.heroRow}><Hero step={step} onSheet={() => go("stocks")} /></div>
          <div className={s.colA}><Live step={step} played={played} replay={replay} onOpen={setOpen} anchors={anchors} /></div>
          <div className={s.colB}><Stocks step={step} anchors={anchors} /><RuleCard step={step} rule={saved ?? model.rule} edit={on?.editRule ?? (() => setEditing(true))} /></div>
          {slots?.afterRule && <div className={s.after}>{slots.afterRule}</div>}
          <Activity step={step} onOpen={setOpen} onAll={() => go("activity")} />
          {slots?.stocks && <div className={s.extra}>{slots.stocks}</div>}
        </div>
      </main>
      <Details row={open} step={step} onClose={() => setOpen(null)} />
      <OnRuleSaved value={setSaved}>
        <RuleSheet open={editing} onClose={() => setEditing(false)} theme={theme} />
      </OnRuleSaved>
      <nav className={s.tabbar} aria-label="Sections">
        <div>
          {TABS.map(([id, label, Icon]) => (
            <button key={id} aria-pressed={tab === id} onClick={() => go(id)}>
              {tab === id && <motion.span layoutId="d-tab" className={s.thumb} transition={SNAP} style={{ borderRadius: 14 }} />}
              <motion.span className={s.tabIcon} animate={{ scale: tab === id ? [1, 1.2, 1] : 1 }} transition={{ duration: 0.32 }}><Icon size={21} weight={tab === id ? "fill" : "regular"} aria-hidden /></motion.span><span>{label}</span>
            </button>
          ))}
        </div>
      </nav>
    </LayoutGroup>
    </SceneCtx.Provider>
  );
}

/** How a chip opens (transitions.dev's resize timing), run as a layout animation so its neighbours glide aside on transforms. */
const OPEN = { type: "tween", duration: 0.3, ease: [0.22, 1, 0.36, 1] } as const;
/** The stocks to try: each is its logo. Under the mouse (or keyboard focus) a chip opens to show its name and pushes the
 * rest along the row, onto the next line if it must; it closes when the pointer leaves. A tap on a phone only picks. */
export function Picks({ weights, toggle, row = 4 }: { weights: Record<string, number>; toggle: (t: string) => void; row?: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const shut = (t: string) => setOpen((o) => (o === t ? null : o));
  return (
    <div className={s.tryPicks} role="group" aria-label="Stocks to invest in">
      {MARKET.map((m, i) => (
        <Fragment key={m.t}>
        <motion.button type="button" layout transition={OPEN} whileTap={PRESS} style={{ borderRadius: 6 }} /* the card's --in on desktop, as a number so motion keeps it round while the chip grows */
          aria-pressed={!!weights[m.t]} aria-label={m.name} data-open={open === m.t || undefined} onClick={() => toggle(m.t)}
          onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(m.t); }} onPointerLeave={(e) => { if (e.pointerType === "mouse") shut(m.t); }}
          onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setOpen(m.t); }} onBlur={() => shut(m.t)}>
          <motion.span layout="position" transition={OPEN} className={s.pickLogo}><Logo t={m.t} size={22} /></motion.span>
          <AnimatePresence initial={false} mode="popLayout">
            {open === m.t && (
              <motion.span key="name" layout="position" className={s.pickName} aria-hidden
                initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0, transition: { duration: 0.2, delay: 0.06 } }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
                {m.name}
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>
        {/* fixed rows on wide screens, with room for the longest name: an open chip never wraps away from the pointer */}
        {(i + 1) % row === 0 && <span className={s.pickBreak} aria-hidden />}
        </Fragment>
      ))}
    </div>
  );
}

/** The landing page: set a payment, a split and your stocks, and the account beside it plays exactly that.
 * The story view on the design page passes the rest: `rule`, shared with its sections below; `settle`, where a change
 * shows the result at once and the payment plays only when asked; `linked`, the sample's labels and the story's joins
 * (the cards close into one surface while the split is held, and the steps in `walk` set the payment by the scroll);
 * `more`, controls under the try card's own; `rows`, lines under the payment's split. */
export function Landing({ rule: given, settle, linked, more, rows, walk }: {
  rule?: RuleState; settle?: boolean; linked?: boolean; more?: (play: () => void) => React.ReactNode; rows?: React.ReactNode; walk?: { title: string; steps: string[][] };
} = {}) {
  const own = useRule(), rule = given ?? own;
  const theme = useContext(Theme), { cta } = useModel();
  const anchors = useAnchors();
  const order = (t: string) => MARKET.findIndex((m) => m.t === t);
  const legs = [...rule.plan.legs].sort((a, b) => order(a.t) - order(b.t)), key = `${rule.pay}|${rule.keep}|${legs.map((l) => l.t + l.usd).join()}`; // in the order of the chips
  const scene = useMemo<Scene>(() => ({ // an empty account that this one payment lands in
    pay: { ...ROWS[0], id: "yours", title: "Your client", via: "Pay link", cash: rule.pay, buys: legs, state: "Invested" },
    prev: null, latest: null, cash: rule.pay - legs.reduce((a, l) => a + l.usd, 0), pots: legs.map((l) => ({ t: l.t, now: l.usd, before: 0 })), gain: null,
  }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const sequence = useSequence(legs.length, !settle), { replay, run } = sequence;
  const [asked, setAsked] = useState<string | null>(null); // settle: the figures last asked to play; any other shows at rest
  const play = () => { setAsked(key); replay(); };
  const still = useReducedMotion();
  const main = useRef<HTMLElement>(null), steps = useRef<HTMLOListElement>(null);
  const [held, setHeld] = useState(false); // the story: the split is being set
  const [fits, setFits] = useState(false); // the row stays beside its steps only where it fits the screen
  useEffect(() => { if (!walk) return; const m = matchMedia("(min-width: 1152px) and (min-height: 720px)"), read = () => setFits(m.matches); read(); m.addEventListener("change", read); return () => m.removeEventListener("change", read); }, [!!walk]); // eslint-disable-line react-hooks/exhaustive-deps
  const pinned = fits && !still; // with motion off the row stays finished
  const beat = useWalk(steps, pinned, legs.length);
  const step = beat !== null ? (beat > 3 + legs.length ? ends(legs.length).rest : beat) : settle && asked !== key ? ends(legs.length).rest : sequence.step;
  const last = useRef(step), jump = beat !== null && (step < last.current || step > last.current + 1); // a scroll that goes back or skips beats lands its buys at once
  const walked = useRef(false), leaving = beat === null && walked.current; // the scroll has gone back above the steps: the row returns to rest at once
  useEffect(() => { last.current = step; walked.current = beat !== null; }, [step, beat]);
  const [wide, setWide] = useState(false); // the hand-off needs the try card and the payment side by side
  useEffect(() => { const m = matchMedia("(min-width: 1152px)"), read = () => setWide(m.matches); read(); m.addEventListener("change", read); return () => m.removeEventListener("change", read); }, []);
  const handoff = wide && !still && run > 0;
  useEffect(() => { // wide: the row beside the try card grows to its height, so both end on one line
    const el = main.current, card = el?.querySelector<HTMLElement>("#rule");
    if (!linked || !el || !card) return;
    const set = () => { // its height, and where it starts on the page (the pinned cards never sit lower than that)
      el.style.setProperty("--try-h", `${card.offsetHeight}px`);
      el.style.setProperty("--try-top", `${card.getBoundingClientRect().top + scrollY}px`);
    };
    const o = new ResizeObserver(set);
    o.observe(card); o.observe(el);
    return () => o.disconnect();
  }, [linked]);
  const first = useRef(true), holding = useRef(false), waiting = useRef(false);
  useEffect(() => { // a change to the controls plays the payment again, once the hand has settled; a slider waits to be let go
    if (first.current) { first.current = false; return; }
    if (settle) return;
    if (holding.current) { waiting.current = true; return; }
    const t = setTimeout(replay, 450);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const release = () => { holding.current = false; if (waiting.current) { waiting.current = false; replay(); } if (held) setHeld(false); };
  const hold = () => { holding.current = true; if (linked) setHeld(true); };
  const shown = useRef(key); // settle: a change ends any play, so no timer runs behind the figures at rest
  useEffect(() => { if (settle && shown.current !== key) { shown.current = key; sequence.stop(); } }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SceneCtx.Provider value={scene}>
     <Sampled.Provider value={!!linked}>
      <LayoutGroup>
        <main ref={main} className={linked ? `${s.landing} ${s.linked}` : s.landing} data-setting={held || undefined} data-pinned={pinned || undefined} id="content" tabIndex={-1}>
          <div className={s.pitch}>
            <h1>Your pay lands here and invests itself.<FallingCoins /></h1>
            <p>Get paid in USDC on Base. Part of every payment buys the stocks you pick, straight into your own wallet.</p>
            <div className={`${s.card} ${s.tryCard}`} id="rule">
              <p className={s.tryPay} ref={(el) => { anchors.current.from = el?.querySelector("label") ?? null; }}>If <PayInput value={rule.pay} onChange={rule.setPay} label="Payment to try, in dollars" className={s.tryInput} /> lands</p>
              <div className={s.trySplit}>
                <span><span>Keep {rule.keep}%</span><span className={s.inv}>Invest {100 - rule.keep}%</span></span>
                <SplitBar keep={rule.keep} setKeep={rule.setKeep} weights={rule.weights} label="Share of each payment kept as USDC"
                  input={{ onPointerDown: hold, onPointerUp: release, onPointerCancel: release, onBlur: release, onKeyUp: linked ? release : undefined,
                    onKeyDown: linked ? (e) => { if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End" || e.key.startsWith("Page")) hold(); } : undefined }} />
              </div>
              <Picks weights={rule.weights} toggle={rule.toggle} />
              {more?.(play)}
            </div>
            <div className={s.pitchCta}>
              {cta ? <motion.button type="button" whileTap={PRESS} className={`${s.pill} ${s.cta}`} onClick={cta.onClick} disabled={cta.busy}>{cta.label}</motion.button>
                : <Connect theme={theme} className={`${s.pill} ${s.cta}`}>Connect wallet</Connect>}
              <span>{cta ? cta.note : "Base Account or the wallet you already use"}</span>
            </div>
            <ul className={s.with}>
              <li><Logo t="BASE" size={18} />Runs on Base</li>
              <li><Logo t="COINBASE" size={18} />Stock tokens by Coinbase</li>
              <li><Logo t="AERODROME" size={18} />Swaps on Aerodrome</li>
              <li><Logo t="CHAINLINK" size={18} />Prices from Chainlink</li>
            </ul>
          </div>
          {walk && <>
            <h2 className={s.how} id="st-how">{walk.title}</h2>
            <ol className={s.walk} ref={steps} aria-labelledby="st-how">
              {walk.steps.map(([title, you, nest], i) => (
                <li key={title} id={i ? undefined : "how"} className={s.step} data-on={(beat !== null && Math.min(beat, 3) === i) || undefined}>
                  <span className={s.num} aria-hidden>{i + 1}</span>
                  <div className={s.stepText}><h3>{title}</h3><p><b>You:</b> {you}</p><p><b>Nest:</b> {nest}</p></div>
                </li>
              ))}
            </ol>
          </>}
          <Skip.Provider value={jump || leaving}><Cut.Provider value={step === 0 || beat !== null || leaving || held}><div className={s.stage}>
            <div className={s.stageNote}><HeadsUp note={notes(step, scene.pay, linked)} /></div>
            <Flights step={step} anchors={anchors} />
            {handoff && step === 0 && <HandOff key={run} text={`+${usd(rule.pay, 0)}`} anchors={anchors} />}
            <Hero step={step} onSheet={() => {}} />
            <Live step={step} played={beat !== null || !settle || asked === key} replay={settle ? play : replay} onOpen={() => {}} anchors={anchors} hold={beat === null} rows={rows} />
            <Stocks step={step} anchors={anchors} />
            {linked && <><span className={s.slab} aria-hidden /></>}
          </div></Cut.Provider></Skip.Provider>
        </main>
      </LayoutGroup>
     </Sampled.Provider>
    </SceneCtx.Provider>
  );
}

/** Light or dark. Where the browser can, the new theme opens as a circle from the button (the "dark mode wipe"). */
export function useFlip() {
  const still = useReducedMotion();
  const [dark, setDark] = useState(false);
  const flip = (e: React.MouseEvent) => {
    const doc = document as Document & { startViewTransition?: (go: () => void) => { finished: Promise<void> } };
    if (still || !doc.startViewTransition) { setDark((v) => !v); return; }
    const box = e.currentTarget.getBoundingClientRect(), root = document.documentElement;
    root.style.setProperty("--wipe-x", `${box.left + box.width / 2}px`);
    root.style.setProperty("--wipe-y", `${box.top + box.height / 2}px`);
    root.dataset.wipe = "";
    doc.startViewTransition(() => flushSync(() => setDark((v) => !v))).finished.finally(() => { delete root.dataset.wipe; });
  };
  return { dark, flip };
}
const themeOf = (dark: boolean) => `${d4Theme} ${dark ? s.dark : ""}`;
/** The theme class a sheet opened from outside these screens needs, since sheets render outside the page. */
export const liveTheme = themeOf;

/** The page around a view: theme, backdrop, header and, for the sample, the foot line. */
export function Page({ dark, flip, depth = 1, tint = "blue", ground = "lines", landing, foot, live, children }: {
  dark: boolean; flip: (e: React.MouseEvent) => void; depth?: 0 | 1 | 2; tint?: "blue" | "olive"; ground?: "lines" | "plain"; landing?: boolean; foot: boolean; live?: boolean; children: React.ReactNode;
}) {
  const theme = themeOf(dark), own = useModel().foot;
  return (
    <MotionConfig reducedMotion="user">
      <Theme.Provider value={theme}>
        <div className={`${theme} ${s.page}`} data-depth={depth} data-tint={tint} data-live={live || undefined}>
          {live && <a className="skip" href="#content">Skip to content</a>}
          {ground === "lines" && <Backdrop />}
          <Header landing={landing} dark={dark} flip={flip} />
          {children}
          {foot && <p className={s.foot}>Sample account {short(SAMPLE)} · example figures</p>}
          {own && <div className={s.appFoot}>{own}</div>}
        </div>
      </Theme.Provider>
    </MotionConfig>
  );
}

/** The account page for a model: what the real app renders. Give `dark` and `onFlip` to keep the theme outside. */
export function LiveApp({ model, dark, onFlip }: { model: LiveModel; dark?: boolean; onFlip?: (e: React.MouseEvent) => void }) {
  const own = useFlip();
  const [d, f] = dark !== undefined && onFlip ? [dark, onFlip] : [own.dark, own.flip];
  return (
    <ModelCtx.Provider value={model}>
      <Page dark={d} flip={f} foot={model.sample} live={!model.sample}><AppHome /></Page>
    </ModelCtx.Provider>
  );
}

/** The same page frame (theme, backdrop, header) around something else: the setup steps, or an account still loading. */
export function LiveShell({ dark, onFlip, header, foot, ground, children }: { dark: boolean; onFlip: (e: React.MouseEvent) => void; header?: LiveModel["header"]; foot?: React.ReactNode; ground?: "lines" | "plain"; children: React.ReactNode }) {
  const model: LiveModel = { sample: false, rows: [], holdings: [], price: () => 0, cash: 0, rule: null, used: 0, gain: null, header, foot };
  return (
    <ModelCtx.Provider value={model}>
      <Page dark={dark} flip={onFlip} foot={false} ground={ground} live>{children}</Page>
    </ModelCtx.Provider>
  );
}

export function D4({ view, depth, tint, ground, onView, payer }: { view: "app" | "landing" | "setup"; depth: 0 | 1 | 2; tint: "blue" | "olive"; ground: "lines" | "plain"; onView: (v: "app") => void; payer?: boolean }) {
  const { dark, flip } = useFlip();
  const theme = themeOf(dark);
  if (payer) return <PayLinkSheet open theme={theme} onClose={() => location.replace(location.pathname)} />; // someone opened a sample pay link
  return (
    <ModelCtx.Provider value={SAMPLE_MODEL}>
      <Page dark={dark} flip={flip} depth={depth} tint={tint} ground={ground} landing={view === "landing"} foot>
        {view === "app" ? <AppHome /> : view === "landing" ? <Landing /> : <Setup theme={theme} onDone={() => onView("app")} />}
      </Page>
    </ModelCtx.Provider>
  );
}
