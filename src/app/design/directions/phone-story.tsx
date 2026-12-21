"use client";

// Nest's landing on a phone (≤720px): its own story of the same sample payment. The first screen is the headline and the
// try card; under it one stage shows the payment land, split, buy and settle as the account's home. The stage is drawn
// from one beat (0 to 4) and one count of the play's events, so every figure on it comes from the same place.
// The scroll sets the beat: the stage stays put under the site's header while the page moves under it.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowClockwise, ArrowDownLeft, Check } from "@phosphor-icons/react";
import { MARKET, usd } from "./data";
import { Theme, useModel } from "./d4";
import { MARK } from "./marks";
import { Connect, Logo, PayInput, nameOf, type RuleState } from "./shared";
import { FallingCoins } from "./falling-coins";
import { TAG, fig, held, ordered } from "./story";
import d from "./d4.module.css";
import p from "./phone-story.module.css";

const SNAP = { type: "spring", stiffness: 420, damping: 32 } as const;
const SHOWN = 3; // buys drawn one by one; a longer list ends in one row for the rest
const AIR = 420; // how long a buy is in the air, in ms
const WORDS = ["", "Lands", "Splits", "Buys", "In your wallet"];

/** The sample payment as the stage shows it: taken from the rule's own plan, so kept plus the buys is the payment. */
type Buy = { t: string; name: string; usd: number };
export type Scene = { key: string; count: number; pay: number; keep: number; kept: number; invest: number; buys: Buy[]; back: number };
export function sceneOf(rule: RuleState, on: boolean): Scene {
  const legs = on ? ordered(rule.plan.legs).filter((l) => l.usd > 0) : [], cents = (n: number) => Math.round(n * 100) / 100;
  const buys: Buy[] = legs.length <= SHOWN ? legs.map((l) => ({ t: l.t, name: nameOf(l.t), usd: l.usd }))
    : [...legs.slice(0, SHOWN - 1).map((l) => ({ t: l.t, name: nameOf(l.t), usd: l.usd })), { t: "", name: `${legs.length - SHOWN + 1} more stocks`, usd: cents(legs.slice(SHOWN - 1).reduce((a, l) => a + l.usd, 0)) }];
  const invest = cents(buys.reduce((a, b) => a + b.usd, 0));
  return { key: `${rule.pay}|${rule.keep}|${on}|${legs.map((l) => l.t + l.usd).join()}`, count: legs.length, pay: rule.pay, keep: rule.keep, kept: cents(rule.pay - invest), invest, buys, back: on && rule.plan.capped ? held(rule) : 0 };
}

/** When each buy leaves and lands, in ms from the start of the buys beat. The last one lands inside a second and a half. */
function buyEvents(n: number) {
  const gap = n > 1 ? Math.min(260, 700 / (n - 1)) : 0, out: { at: number; land: boolean }[] = [];
  for (let i = 0; i < n; i++) out.push({ at: 350 + i * gap, land: false }, { at: 350 + i * gap + AIR, land: true });
  return out.sort((a, b) => a.at - b.at);
}
const eventsOf = (beat: number, n: number) => (beat === 2 ? [{ at: 480, land: false }] : beat === 3 ? buyEvents(n) : []);
/** Everything the stage shows at a beat, once `seen` of that beat's events have passed (Infinity: the beat finished). */
export function stateAt(sc: Scene, beat: number, seen: number) {
  const n = sc.buys.length, ev = eventsOf(beat, n).slice(0, seen);
  const landed = beat > 3 ? n : beat === 3 ? ev.filter((e) => e.land).length : 0;
  const stocks = Math.round(sc.buys.slice(0, landed).reduce((a, b) => a + b.usd, 0) * 100) / 100;
  return { cut: beat > 2 || (beat === 2 && seen >= 1), launched: beat > 3 ? n : beat === 3 ? ev.filter((e) => !e.land).length : 0, landed, stocks, cash: beat === 0 ? 0 : Math.round((sc.pay - stocks) * 100) / 100 };
}

/** How many of a beat's events have passed. A beat that is played counts them on a frame clock; any other
 * arrival (a skip, a step back, motion off, new figures) shows the beat finished at once. */
function useSeen(beat: number, key: string, played: boolean, n: number) {
  const id = `${beat}|${key}`;
  const [st, setSt] = useState({ id, seen: played ? 0 : Infinity });
  useEffect(() => {
    const ev = eventsOf(beat, n);
    if (!played || !ev.length) { setSt({ id, seen: Infinity }); return; }
    let raf = 0, t = 0, last = performance.now(), seen = 0;
    setSt({ id, seen: 0 });
    const step = (now: number) => {
      t += Math.min(now - last, 50);
      last = now;
      let k = seen;
      while (k < ev.length && t >= ev[k].at) k++;
      if (k !== seen) { seen = k; setSt({ id, seen: k === ev.length ? Infinity : k }); }
      if (k < ev.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [id, played]); // eslint-disable-line react-hooks/exhaustive-deps
  return st.id === id ? st.seen : played ? 0 : Infinity; // the render a beat changes in never shows the last beat's count
}

/** True while the stage is first drawn after an arrival that is not played: nothing animates in. */
const Instant = createContext(false);
const useFrom = () => { const now = useContext(Instant); return <T,>(from: T) => (now ? false : from); };

/** A figure changes by a swap: the old one leaves upward as the new one comes in from below. No digit ever rolls. */
function Swap({ children, name }: { children: string; name?: string }) {
  const from = useFrom();
  return (
    <span className={p.swap} data-fig={name}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={children} initial={from({ y: "55%", opacity: 0 })} animate={{ y: 0, opacity: 1 }} exit={{ y: "-55%", opacity: 0 }} transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}>{children}</motion.span>
      </AnimatePresence>
    </span>
  );
}

/** One message in the stage's top slot: the icon lands first, the words open a moment later. */
function HeadsUp({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) {
  const from = useFrom();
  return (
    <motion.div className={`${d.heads} ${p.heads}`} style={{ borderRadius: 28 }} role="status" initial={from({ y: -64, scaleX: 0.5, opacity: 0 })} animate={{ y: 0, scaleX: 1, opacity: 1 }} exit={{ y: -40, opacity: 0, transition: { duration: 0.16 } }} transition={SNAP}>
      <motion.span className={d.headsIcon} initial={from({ scale: 0.4 })} animate={{ scale: 1 }} transition={SNAP}>{icon}</motion.span>
      <motion.span className={`${d.headsText} ${p.headsText}`} initial={from({ opacity: 0, x: -8 })} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.22, duration: 0.2 }}><b>{title}</b><span>{detail}</span></motion.span>
    </motion.div>
  );
}

type Spots = React.RefObject<{ amt: Record<string, HTMLElement | null>; pot: Record<string, HTMLElement | null> }>;
/** Where an element sits inside the stage, from the layout itself: a card still sliding into place reads as arrived. */
function spot(el: HTMLElement, stage: HTMLElement) {
  let x = 0, y = 0;
  for (let e: HTMLElement | null = el; e && e !== stage; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
/** One buy in the air: the row's amount lifts off, arcs and falls onto its stock. It is drawn inside the stage, so it
 * goes where the stage goes whatever the page does under it. */
function Flight({ id, text, spots, stage }: { id: string; text: string; spots: Spots; stage: React.RefObject<HTMLElement | null> }) {
  const [path, setPath] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  useLayoutEffect(() => {
    const a = spots.current.amt[id], b = spots.current.pot[id], st = stage.current;
    if (!a || !b || !st) return;
    const from = spot(a, st), to = spot(b, st);
    setPath({ x: from.x + from.w, y: from.y + from.h / 2, dx: to.x + to.w / 2 + 34 - (from.x + from.w), dy: to.y + to.h / 2 - (from.y + from.h / 2) }); // onto the stock itself
  }, [id, spots, stage]);
  if (!path) return null;
  const s = AIR / 1000;
  return (
    <span className={p.fly} aria-hidden style={{ left: path.x, top: path.y }}>
      <motion.b className={d.amt} style={{ borderRadius: 11 }} initial={{ x: 0, y: 0, scale: 1 }} animate={{ x: path.dx, y: [0, -10, path.dy], scale: [1, 1.18, 0.9], opacity: [1, 1, 0.6] }}
        transition={{ duration: s, x: { duration: s, ease: [0.1, 0.6, 0.3, 1] }, y: { duration: s, times: [0, 0.3, 1], ease: ["easeOut", "easeIn"] }, scale: { duration: s, times: [0, 0.3, 1] }, opacity: { duration: s, times: [0, 0.8, 1] } }}>
        {text}
      </motion.b>
    </span>
  );
}

const Mark = () => <svg className={d.heroArt} viewBox={MARK.crop ?? "8 8 84 84"} preserveAspectRatio="xMidYMid slice" aria-hidden><path d={MARK.kept} /><path d={MARK.invested} /></svg>;
const BuyLogo = ({ b, size }: { b: Buy; size: number }) => (b.t ? <Logo t={b.t} size={size} /> : <span className={p.more} style={{ width: size, height: size }} aria-hidden>+</span>);

/** The stage: one payment at one beat. Everything on it reads `stateAt`. */
function Stage({ sc, beat, played, again }: { sc: Scene; beat: number; played: boolean; again: () => void }) {
  const [fresh, setFresh] = useState(true); // this stage's first frame: an arrival that is not played draws finished
  useEffect(() => setFresh(false), []);
  const instant = fresh && !played;
  const n = sc.buys.length, seen = useSeen(beat, sc.key, played, n), at = stateAt(sc, beat, seen);
  const theme = useContext(Theme), { cta } = useModel();
  const stage = useRef<HTMLDivElement>(null), spots: Spots = useRef({ amt: {}, pot: {} });
  const from = <T,>(v: T) => (instant ? false : v);
  const id = (b: Buy, i: number) => b.t || `more${i}`;
  const R = 21, C = 2 * Math.PI * R;
  const rise = { initial: from({ y: 56, opacity: 0 }), animate: { y: 0, opacity: 1 }, exit: { opacity: 0, transition: { duration: 0.12 } }, transition: SNAP };
  const word = beat === 2 ? (at.cut ? "Split by your rule" : "Landed") : beat === 3 && at.landed < n ? `Buying ${Math.min(at.launched || 1, n)} of ${n}` : n ? `Would buy ${sc.count === 1 ? "1 stock" : `${sc.count} stocks`}` : "All kept";
  const lines = ["Sign your rule once. Nest does this on every payment.", "A client pays your link.", sc.invest ? "Your rule cuts it. Nothing for you to do." : "Nothing to invest: all of it stays as USDC.",
    n ? "Nest buys them for you. You approve nothing." : "No buys this time.", "Hold, send or sell any time."];
  return (
    <Instant.Provider value={instant}>
      <div className={p.stage} ref={stage} data-beat={beat} data-pay={sc.pay} data-kept={sc.kept} data-invest={sc.invest} data-cash={at.cash} data-stocks={at.stocks} data-cut={at.cut || undefined}>
        <div className={p.slot}>
          <AnimatePresence initial={false} mode="popLayout">
            {beat === 0 && <motion.p key="sign" className={p.sign} exit={{ opacity: 0, transition: { duration: 0.12 } }}>{lines[0]}</motion.p>}
            {beat === 1 && <HeadsUp key="in" icon={<ArrowDownLeft size={18} weight="bold" aria-hidden />} title={`Sample: +${fig(sc.pay)} from Your client`} detail="No money moves" />}
            {(beat === 2 || beat === 3) && (
              <motion.div key="pill" className={p.pill} style={{ borderRadius: 28 }} initial={from({ y: 70, scaleX: 1.04, scaleY: 1.9, opacity: 0 })} animate={{ y: 0, scaleX: 1, scaleY: 1, opacity: 1 }} exit={{ y: 40, scaleY: 1.6, opacity: 0, transition: { duration: 0.18 } }} transition={SNAP}>
                <Logo t="USDC" size={26} />
                <span className={p.pillText}><small>Sample balance · no money moves</small><b><Swap name="cash">{usd(at.cash)}</Swap></b></span>
                <AnimatePresence initial={false} mode="popLayout"><motion.span key={beat} className={p.pillWord} initial={from({ y: 10, opacity: 0 })} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={{ duration: 0.2 }}>{WORDS[beat]}</motion.span></AnimatePresence>
              </motion.div>
            )}
            {beat === 4 && <HeadsUp key="done" icon={<Check size={18} weight="bold" aria-hidden />} title={n ? `Sample: ${fig(sc.invest)} would buy ${sc.count === 1 ? "1 stock" : `${sc.count} stocks`}` : `Sample: all ${fig(sc.pay)} kept`} detail="No money moves" />}
          </AnimatePresence>
        </div>
        {/* the card's place closes the moment it leaves, so what comes under it is laid out once; the card itself fades over it */}
        <div className={p.balHold} data-on={beat < 2 || beat === 4 || undefined}>
        <AnimatePresence initial={false}>
          {(beat < 2 || beat === 4) && (
            <motion.section key="bal" className={`${d.hero} ${p.bal}`} style={{ borderRadius: 30 }} aria-label="Sample balance" initial={from({ y: -70, scaleY: 0.42, opacity: 0 })} animate={{ y: 0, scaleY: 1, opacity: 1 }} exit={{ y: -84, scaleY: 0.4, opacity: 0, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }} transition={SNAP}>
              <Mark />
              <p className={d.heroLabel}><span>Sample balance</span><span><Logo t="USDC" size={18} />USDC on Base</span></p>
              {/* the payment lands as the whole figure at once; the card takes the knock */}
              <motion.p className={`${d.heroFigure} ${p.balFig}`} key={beat === 1 ? "hit" : "rest"} initial={from(beat === 1 ? { scale: 1.08 } : { scale: 1 })} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 380, damping: 14 }}><Swap name="cash">{usd(at.cash)}</Swap></motion.p>
              <p className={d.heroSub}>{beat === 4 && sc.invest > 0 ? `Sample · total ${fig(sc.pay)}, ${fig(at.stocks)} in stocks` : TAG}</p>
            </motion.section>
          )}
        </AnimatePresence>
        </div>
        <div className={p.line}>
          <AnimatePresence initial={false} mode="popLayout">
            {beat > 0 && <motion.p key={beat} initial={from({ y: 12, opacity: 0 })} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0, transition: { duration: 0.12 } }} transition={{ duration: 0.24, delay: 0.06 }}><b>{WORDS[beat]}.</b> {lines[beat]}</motion.p>}
          </AnimatePresence>
        </div>
        <AnimatePresence initial={false} mode="popLayout">
          {beat >= 2 && (
            <motion.section key="pay" layout className={`${d.card} ${p.card}`} style={{ borderRadius: 26 }} aria-label="Latest payment" {...rise} transition={{ ...SNAP, layout: SNAP }}>
              <motion.p layout="position" className={p.tag}>{TAG}</motion.p>
              <motion.div layout="position" className={d.payHead}>
                <span className={`${d.avatar} ${p.avatar}`} aria-hidden>YC</span>
                <span className={d.payWho}><b>Your client</b><small>Pay link</small></span>
                <span className={d.payAmt}><b data-fig="pay">+{usd(sc.pay)}</b><small><Swap>{word}</Swap></small></span>
              </motion.div>
              {/* the bar comes in whole behind its coin, then the rule cuts it where it stands */}
              <motion.div layout="position" className={`${d.track} ${p.bar}`} role="img" aria-label={at.cut ? `Kept ${usd(sc.kept)}, would buy ${usd(sc.invest)}` : `${usd(sc.pay)}, not split yet`}>
                <motion.div className={p.fill} initial={from({ x: "-100%" })} animate={{ x: 0 }} transition={{ duration: 0.34, delay: 0.1, ease: [0.3, 0, 0.2, 1] }}>
                  <i style={{ flexGrow: Math.max(sc.kept, 0) }} className={d.kept} />
                  {sc.buys.map((b, i) => <i key={id(b, i)} style={{ flexGrow: b.usd }} className={`${d.leg} ${p.leg}`}><motion.i className={p.whole} initial={false} animate={{ opacity: at.cut ? 0 : 1 }} transition={{ duration: instant ? 0 : 0.18, delay: instant ? 0 : i * 0.05 }} /></i>)}
                  {!instant && beat === 2 && <motion.span className={p.coin} initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: 0.5, duration: 0.2 }}><Logo t="USDC" size={18} /></motion.span>}
                </motion.div>
              </motion.div>
              {beat === 4 ? <motion.p layout="position" className={p.sum} initial={from({ opacity: 0 })} animate={{ opacity: 1 }}><span data-fig="kept">{usd(sc.kept)}</span> kept{n > 0 && <> · <span className={d.inv}>{usd(sc.invest)}</span> would buy {sc.count === 1 ? "1 stock" : `${sc.count} stocks`}</>}{sc.back > 0 && <small>Weekly limit: {fig(sc.back)} kept back</small>}</motion.p> : (
              <dl className={p.rows} data-cut={at.cut || undefined}>
                <div style={{ "--i": 0 } as React.CSSProperties}><dt><Logo t="USDC" size={20} /><span>Kept as USDC{sc.back > 0 && <small className={p.back}>Weekly limit keeps {fig(sc.back)} back</small>}</span></dt><dd data-fig="kept">{usd(sc.kept)}</dd></div>
                {sc.buys.map((b, i) => {
                  const flying = beat === 3 && i < at.launched && i >= at.landed, done = i < at.landed;
                  return (
                    <div key={id(b, i)} style={{ "--i": i + 1 } as React.CSSProperties}>
                      <dt><BuyLogo b={b} size={20} /><span>{b.name}<small data-state={flying ? "Investing" : done ? "Invested" : undefined}>{done && <Check size={12} weight="bold" aria-hidden />}<Swap>{flying ? "Buying" : "Would buy"}</Swap></small></span></dt>
                      <dd data-fig="buy" ref={(el) => { spots.current.amt[id(b, i)] = el; }}>{usd(b.usd)}</dd>
                    </div>
                  );
                })}
              </dl>)}
            </motion.section>
          )}
          {beat >= 3 && (
            <motion.section key="stocks" layout="position" className={`${d.card} ${p.card}`} aria-label="Your stocks" {...rise} transition={{ ...SNAP, delay: instant ? 0 : 0.06, layout: SNAP }}>
              <div className={d.cardHead}><h2>Your stocks <small className={p.sample}>Sample</small></h2><span className={p.total}>{at.landed > 0 && <Swap name="stocks">{usd(at.stocks)}</Swap>}</span></div>
              {n === 0 ? <p className={p.none}>No buys from this payment. All {fig(sc.pay)} stays as USDC.</p> : (
                <ul className={`${d.pots} ${p.pots}`} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
                  {sc.buys.map((b, i) => {
                    const here = i < at.landed;
                    return (
                      <li key={id(b, i)}>
                        <motion.span className={d.pot} ref={(el) => { spots.current.pot[id(b, i)] = el; }} initial={false} animate={here && !instant ? { scaleX: [1, 1.14, 0.96, 1], scaleY: [1, 0.88, 1.05, 1] } : { scaleX: 1, scaleY: 1 }} transition={{ duration: 0.45, times: [0, 0.3, 0.65, 1] }}>
                          <svg viewBox="0 0 48 48" aria-hidden><circle cx="24" cy="24" r={R} className={d.ringBg} /><circle cx="24" cy="24" r={R} className={d.ring} strokeDasharray={C} style={{ strokeDashoffset: C * (1 - (here && at.stocks ? b.usd / at.stocks : 0)), transitionDuration: instant ? "0s" : undefined }} /></svg>
                          <BuyLogo b={b} size={28} />
                        </motion.span>
                        <span className={d.potName}>{b.name}</span>
                        <span className={`${d.potNum} ${p.potNum}`}>{here && <Swap name="pot">{usd(b.usd)}</Swap>}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </motion.section>
          )}
          {beat === 4 && (
            <motion.div key="acts" className={p.acts} initial={from({ y: 30, opacity: 0 })} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ ...SNAP, delay: instant ? 0 : 0.18 }}>
              {cta ? <button type="button" className={`${d.pill} ${d.cta}`} onClick={cta.onClick} disabled={cta.busy}>{cta.label}</button> : <Connect theme={theme} className={`${d.pill} ${d.cta}`}>Connect wallet</Connect>}
              <button type="button" className={p.again} onClick={again}><ArrowClockwise size={16} aria-hidden />Play again</button>
            </motion.div>
          )}
        </AnimatePresence>
        {beat === 3 && !instant && sc.buys.map((b, i) => i < at.launched && i >= at.landed && <Flight key={id(b, i)} id={id(b, i)} text={`+${usd(b.usd)}`} spots={spots} stage={stage} />)}
      </div>
    </Instant.Provider>
  );
}

type At = { beat: number; played: boolean; epoch: number };

/** The phone's first screen and its stage. `picked` is false
 * while the page has not yet chosen between this tree and the desktop one: then it carries no ids and reads no scroll. */
export function PhoneTop({ rule, on, picked }: { rule: RuleState; on: boolean; picked: boolean }) {
  const still = !!useReducedMotion();
  const live = sceneOf(rule, on);
  const [sc, setSc] = useState(live); // the figures the stage shows: they follow the controls once the hand has stopped
  const [at, setAt] = useState<At>({ beat: 0, played: false, epoch: 0 });
  const go = (beat: number, play = true) => setAt((a) => { if (a.beat === beat) return a; const played = play && !still && beat === a.beat + 1; return { beat, played, epoch: a.epoch + (played ? 0 : 1) }; });
  useEffect(() => { // a change to the controls ends any play at once; the new figures are shown finished, 400 ms after the last change
    if (live.key === sc.key) return;
    setAt((a) => (a.played ? { ...a, played: false, epoch: a.epoch + 1 } : a));
    const t = setTimeout(() => { setSc(live); setAt((a) => ({ ...a, played: false, epoch: a.epoch + 1 })); }, still ? 0 : 400);
    return () => clearTimeout(t);
  }, [live.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const track = useRef<HTMLDivElement>(null);

  useEffect(() => { // the scroll view: the beat is where the stage's track sits against the screen, read once a frame
    if (!picked) return;
    let raf = 0, L = 0, head = 0;
    const size = () => { head = parseFloat(getComputedStyle(track.current?.querySelector(`.${p.stage}`) ?? document.body).top) || 0; L = track.current ? parseFloat(getComputedStyle(track.current, "::after").height) / 2.3 : 0; ask(); }; // the track's own length, set in svh
    const read = () => {
      raf = 0;
      if (!track.current || !L) return;
      // Lands only once the stage has risen to the header, so its heads-up drops in place rather than riding up with it.
      const s = head - track.current.getBoundingClientRect().top, t = [-0.04 * L, 0.3 * L, 1.2 * L, 2.05 * L, 2.3 * L];
      let b = 0;
      while (b < 4 && s >= t[b]) b++;
      go(b);
    };
    const ask = () => { raf ||= requestAnimationFrame(read); };
    size();
    document.documentElement.classList.add(p.snaps); // each beat has a place to rest, so one flick is one beat whatever its strength
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", size);
    return () => { document.documentElement.classList.remove(p.snaps); removeEventListener("scroll", ask); removeEventListener("resize", size); cancelAnimationFrame(raf); };
  }, [picked, still]); // eslint-disable-line react-hooks/exhaustive-deps
  const again = () => {
    track.current?.scrollIntoView({ block: "start", behavior: "auto" }); // back to where the payment lands, and it lands again
    setAt((a) => ({ beat: 1, played: !still, epoch: a.epoch + 1 }));
  };
  const toggle = (t: string) => rule.toggle(t);
  return (
    <main className={p.phone} id={picked ? "content" : undefined} tabIndex={-1} data-beat={at.beat}>
      <div className={p.intro} inert={at.beat >= 2}>
        <h1>Your pay lands here and invests itself.<FallingCoins /></h1>
        <p className={p.sub}>Get paid in USDC on Base. Part of every payment buys the stocks you pick, straight into your own wallet.</p>
        <div className={`${d.card} ${p.try}`} id={picked ? "rule" : undefined}>
          <p className={d.tryPay}>If <PayInput value={rule.pay} onChange={rule.setPay} label="Payment to try, in dollars" className={d.tryInput} /> lands</p>
          <label className={`${d.trySplit} ${p.split}`}>
            <span><span>Keep {rule.keep}%</span><span className={d.inv}>Invest {100 - rule.keep}%</span></span>
            <input type="range" min={20} max={95} step={5} value={rule.keep} onChange={(e) => rule.setKeep(Number(e.target.value))} aria-label="Share of each payment kept as USDC" style={{ "--v": `${((rule.keep - 20) / 75) * 100}%` } as React.CSSProperties} />
          </label>
          <div className={p.chips} role="group" aria-label="Stocks to invest in">
            {MARKET.map((m) => (
              <motion.button key={m.t} type="button" aria-pressed={!!rule.weights[m.t]} onClick={() => toggle(m.t)} whileTap={{ scale: 0.94 }} animate={{ scale: rule.weights[m.t] ? [1, 1.08, 1] : 1 }} transition={{ duration: 0.28 }}>
                <Logo t={m.t} size={22} />{m.name}
              </motion.button>
            ))}
          </div>
          <p className={p.said}><Swap name="said-kept">{fig(sc.kept)}</Swap> stays as USDC · <span className={d.inv}><Swap name="said-invest">{fig(sc.invest)}</Swap></span> would buy stocks<small data-bound={sc.back > 0 || undefined}>{!on ? "Try auto-invest is off" : sc.back > 0 ? `Weekly limit: ${fig(sc.back)} kept back` : `At most ${fig(rule.limit)} a week`}</small></p>
        </div>
      </div>
      <div className={p.track} ref={track} id={picked ? "how" : undefined}>
        {[0, 67.5, 148.5, 207].map((y) => <i key={y} className={p.rest} style={{ top: `${y}svh` }} aria-hidden />)}
        <Stage key={at.epoch} sc={sc} beat={at.beat} played={at.played} again={again} />
      </div>
      <ul className={`${d.with} ${p.with}`}>
        <li><Logo t="BASE" size={18} />Runs on Base</li>
        <li><Logo t="COINBASE" size={18} />Stock tokens by Coinbase</li>
        <li><Logo t="AERODROME" size={18} />Swaps on Aerodrome</li>
        <li><Logo t="CHAINLINK" size={18} />Prices from Chainlink</li>
      </ul>
    </main>
  );
}
