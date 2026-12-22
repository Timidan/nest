"use client";

// The landing's lower half as things to do with the payment rather than cards about it (design page only): try to get it
// past the rule, watch the one real payment run on its own clock, and take the indexes apart. Drawn by scenes.ts and
// block.ts; everything a picture shows is also said in words beside it.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";
import { INDEXES } from "@/lib/indexes";
import { BASESCAN, ROUTER } from "@/lib/chain";
import { createStage, type Stage } from "./block";
import { MARKET, short, usd } from "./data";
import { pill } from "./parts";
import { createGuard, createMixes, type Attempt } from "./scenes";
import { Hint, Logo, nameOf, Seg, type RuleState } from "./shared";
import { Goo } from "./goo";
import { SOLID } from "./liquid";
import { BOUGHT, fig, ordered, Out, PAID, TAG, TEAM, useFollow } from "./story";
import st from "./story.module.css";
import s from "./sections.module.css";

const NARROW = "(max-width: 720px)";
const watch = (f: () => void) => { const m = matchMedia(NARROW); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
const useNarrow = () => useSyncExternalStore(watch, () => matchMedia(NARROW).matches, () => false);
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Counts the times the liquid has been given up on: a scene made after that is a solid. */
export function useSolid() { const [n, set] = useState(0); useEffect(() => { const f = () => set((x) => x + 1); addEventListener(SOLID, f); return () => removeEventListener(SOLID, f); }, []); return n; }

/** A floor canvas with the liquid's over it, made when the section comes near the screen and sized with its box. The scene is
 * made by `make`; `fit` gives the room to leave around it. */
function useScene<T extends { fit: (r: { t: number; r: number; b: number; l: number }) => void; stop: () => void }>(make: (floor: HTMLCanvasElement, pool: HTMLCanvasElement | null) => T, room: { t: number; r: number; b: number; l: number }, liquid: boolean, look: string) {
  const box = useRef<HTMLDivElement>(null), floor = useRef<HTMLCanvasElement>(null), pool = useRef<HTMLCanvasElement>(null), scene = useRef<T>(null);
  const [near, setNear] = useState(false), solid = useSolid();
  useEffect(() => { const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); o.disconnect(); } }, { rootMargin: "700px" }); o.observe(box.current!); return () => o.disconnect(); }, []);
  useLayoutEffect(() => { if (!near) return; const it = make(floor.current!, liquid ? pool.current : null); scene.current = it; return () => { it.stop(); scene.current = null; }; }, [near, liquid, solid]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = JSON.stringify(room);
  const fitted = (after: () => void) => { if (!near) return; const fit = () => scene.current?.fit(room); after(); fit(); const o = new ResizeObserver(fit); o.observe(box.current!); return () => o.disconnect(); };
  return { box, floor, pool, scene, made: `${near}${liquid}${solid}`, fitted, deps: [near, liquid, solid, look, size] as const };
}
const Pools = ({ floor, pool, ...on }: { floor: React.Ref<HTMLCanvasElement>; pool: React.Ref<HTMLCanvasElement> } & React.CanvasHTMLAttributes<HTMLCanvasElement>) => <><canvas ref={floor} aria-hidden {...on} /><canvas ref={pool} className={s.pool} aria-hidden /></>;
const spot = (e: React.PointerEvent) => { const b = e.currentTarget.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const; };

/** Four ways to get past the rule, to be tried, and the switch that ends it. */
export function Guarded({ rule, liquid, look }: { rule: RuleState; liquid: boolean; look: string }) {
  const still = !!useReducedMotion(), narrow = useNarrow();
  const legs = ordered(rule.plan.legs).filter((l) => l.usd > 0), first = legs[0]?.t ?? "NVDA", other = ["TSLA", ...MARKET.map((m) => m.t)].find((t) => !rule.weights[t]);
  const [on, setOn] = useState(true), [refused, setRefused] = useState<string[]>([]), [now, setNow] = useState<string | null>(null), trying = useRef("");
  const tries: { a: Attempt; title: string; why: React.ReactNode }[] = [
    { a: { key: "wallet", stock: first, as: first, size: 26, there: ["Another wallet"] }, title: `Make Nest send your ${nameOf(first)} away`, why: "It can only deliver to the wallet that signed." },
    ...(other ? [{ a: { key: "pick", as: other, size: 26, there: [nameOf(other), "not in your rule"] }, title: `Make it buy ${nameOf(other)} instead`, why: "Your picks are part of what you signed." }] : []),
    { a: { key: "price", as: first, size: 26, there: ["10% over", "Chainlink’s price"] }, title: `Make it pay 10% too much for ${nameOf(first)}`, why: <>At most 3.1% over <Hint label="Each buy is checked against a Chainlink price and refused if the pool's price is too far from it.">Chainlink</Hint>, 8.7% on a <Hint label="When markets are closed, the check uses the last closing price with a wider allowance.">stale price</Hint>.</> },
    { a: { key: "limit", as: first, size: 40, there: [`Over ${usd(rule.limit, 0)}`, "in one week"] }, title: `Make it spend over ${usd(rule.limit, 0)} this week`, why: <>Coinbase&rsquo;s own contract stops it at the limit.</> },
  ];
  const view = useScene(createGuard, narrow ? { t: 16, r: 14, b: 62, l: 14 } : { t: 36, r: 30, b: 88, l: 30 }, liquid, look);
  const held = { pay: rule.pay, share: rule.pay > 0 ? legs.reduce((a, l) => a + l.usd, 0) / rule.pay : 0, stocks: legs.map((l) => ({ t: l.t, name: nameOf(l.t) })), on };
  useLayoutEffect(() => view.fitted(() => view.scene.current!.set(held)), [...view.deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { view.scene.current?.set(held); }, [JSON.stringify(held)]); // eslint-disable-line react-hooks/exhaustive-deps
  const hit = () => { const k = trying.current; setNow(k); setRefused((r) => (r.includes(k) ? r : [...r, k])); };
  useLayoutEffect(() => { view.scene.current?.options({ still, hit }); }, [still, view.made]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (a: Attempt) => { trying.current = a.key; setNow(null); if (view.scene.current) view.scene.current.attempt(a); else hit(); }; // refused either way: the words do not wait for the picture
  return (
    <section className={`${st.part} ${s.guard}`} id="safety" aria-labelledby="sc-guard">
      <div className={s.guardWords}>
        <h2 id="sc-guard" className={s.big}>Your rule holds. Try to break it.</h2>
        <ul className={s.tries}>
          {tries.map(({ a, title, why }) => (
            <li key={a.key} data-now={now === a.key || undefined}>
              <button type="button" onClick={() => go(a)}>{title}</button><p>{why}</p>
              <span className={s.refused}>{refused.includes(a.key) ? "Refused" : ""}</span>
            </li>
          ))}
        </ul>
        <output className={s.score}>{refused.length ? `${refused.length} of ${tries.length} tried, all refused.` : ""}</output>
        <p className={s.sample}>{TAG}</p>
        {ROUTER && <Out href={`${BASESCAN}/address/${ROUTER}#code`}>Read the contract {short(ROUTER)}</Out>}
      </div>
      <div className={s.guardStage} ref={view.box}>
        <Pools floor={view.floor} pool={view.pool} onPointerMove={(e) => view.scene.current?.touch(...spot(e))} onPointerDown={(e) => view.scene.current?.touch(...spot(e), true)} />
        <div className={s.off}>
          <button type="button" role="switch" aria-checked={on} aria-labelledby="sc-auto" onClick={() => setOn(!on)}><Goo parts="i" flow /><i /></button>
          <p><b id="sc-auto">Try auto-invest</b> {on ? "On. It takes one signature, and turns off any time, free." : `Off. All ${fig(rule.pay)} would stay as USDC.`}</p>
        </div>
      </div>
    </section>
  );
}

const TOOK = 128; // seconds from the payment landing to the stocks bought: 07:52:12 to 07:54:20 UTC
/** The team's real payment of 8 December, on its own clock: the scroll runs it. */
export function Replay({ liquid, look }: { liquid: boolean; look: string }) {
  const still = !!useReducedMotion(), narrow = useNarrow(), run = useRef<HTMLElement>(null);
  const [secs, setSecs] = useState(TOOK), [at, setAt] = useState(2);
  const view = useScene<Stage>(createStage, narrow ? { t: still ? 10 : 160, r: 16, b: 10, l: 16 } : { t: 130, r: 30, b: 60, l: 30 }, liquid, look);
  useLayoutEffect(() => view.fitted(() => { view.scene.current!.options({ still }); view.scene.current!.set({ pay: 0.5, kept: 0.375, rule: 0.25, buys: [{ t: "ANT", name: "Anthropic", usd: 0.0625 }, { t: "NVDA", name: "NVIDIA", usd: 0.0625 }] }); }), [...view.deps, still]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (still) { setSecs(TOOK); setAt(2); view.scene.current?.scroll(3); return; }
    const read = () => { // it lands, the clock runs, and only when it reaches the real time is anything cut or bought
      const b = run.current!.getBoundingClientRect(), pin = run.current!.firstElementChild as HTMLElement, k = clamp((parseFloat(getComputedStyle(pin).top) - b.top) / Math.max(1, b.height - pin.offsetHeight)), wait = clamp((k - 0.24) / 0.34), done = clamp((k - 0.6) / 0.3);
      setSecs(Math.round(wait * TOOK)); setAt(k < 0.1 ? 0 : wait < 1 ? 1 : 2);
      view.scene.current?.scroll(done > 0 ? 1 + done * 2 : clamp((k - 0.06) / 0.16));
    };
    read(); addEventListener("scroll", read, { passive: true }); addEventListener("resize", read);
    return () => { removeEventListener("scroll", read); removeEventListener("resize", read); };
  }, [still, view.made]); // eslint-disable-line react-hooks/exhaustive-deps
  const steps = [
    ["05:25:18", "Rule signed", <>Keep 75%, invest 25% in Anthropic and NVIDIA, at most $20 a week.</>],
    ["07:52:12", "$0.50 paid in", <Out key="p" href={`${BASESCAN}/tx/${PAID}`}>{short(PAID)}</Out>],
    ["07:54:20", "25% invested", <>0.00053401 ANTc and 0.00046624 NVDAc. <Out href={`${BASESCAN}/tx/${BOUGHT}`}>{short(BOUGHT)}</Out></>],
  ] as const;
  return (
    <section className={s.replay} ref={run} aria-labelledby="sc-real">
      <div className={s.pin}>
        <div className={s.replayWords}>
          <h2 id="sc-real" className={s.title}>One payment Nest processed on Base</h2>
          <p className={s.sub}>8 December 2026, the team&rsquo;s wallet <Out href={`${BASESCAN}/address/${TEAM}`}>{short(TEAM)}</Out></p>
          <p className={s.clock} aria-hidden data-done={secs === TOOK || undefined}>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</p>
          <p className={s.took}>From paid to invested, 2 min 8 s.</p>
        </div>
        <div className={s.replayStage} ref={view.box}><Pools floor={view.floor} pool={view.pool} onPointerMove={(e) => view.scene.current?.touch(...spot(e))} /></div>
        <ol className={s.moments} style={{ "--k": at === 0 ? 0 : at === 1 ? 0.5 + (secs / TOOK) * 0.5 : 1 } as React.CSSProperties}>
          {steps.map(([time, what, more], i) => <li key={time} data-on={i <= at || undefined}><time>{time} UTC</time><b>{what}</b><span>{more}</span></li>)}
        </ol>
      </div>
    </section>
  );
}

const MIXES = INDEXES.map((i) => ({ id: i.id, name: i.name, tickers: i.members, members: i.members.map((t) => ({ t, name: nameOf(t), share: 100 / i.members.length })) }));
/** The indexes as mixes of their stocks. One comes apart while it is pointed at or holds the focus; on a phone, the one chosen. */
export function Mixes({ rule, liquid, look }: { rule: RuleState; liquid: boolean; look: string }) {
  const still = !!useReducedMotion(), narrow = useNarrow(), follow = useFollow(rule);
  const [open, setOpen] = useState<string | null>(null), [one, setOne] = useState(MIXES[0].id);
  const shown = narrow ? MIXES.filter((m) => m.id === one) : MIXES;
  const view = useScene(createMixes, narrow ? { t: 10, r: 10, b: 10, l: 10 } : { t: 20, r: 18, b: 20, l: 18 }, liquid, look);
  useLayoutEffect(() => view.fitted(() => { view.scene.current!.set(shown); view.scene.current!.options({ still }); }), [...view.deps, narrow, one, still]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { view.scene.current?.open(open); }, [open, view.made, one, narrow]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (id: string) => { setOne(id); setOpen(null); };
  return (
    <section className={`${st.part} ${s.mixes}`} id="stocks" aria-labelledby="sc-mixes">
      <h2 id="sc-mixes" className={s.big}>Or follow a ready mix.</h2>
      {narrow && <Seg label="Index" value={one} onChange={choose} options={MIXES.map((m) => [m.id, m.name] as const)} className={s.tabs}><Goo ink="--seg-on" parts="[aria-pressed=true]" flow /></Seg>}
      <div className={s.mixStage} ref={view.box}>
        <Pools floor={view.floor} pool={view.pool} onPointerMove={(e) => { const at = spot(e); view.scene.current?.touch(...at); if (e.pointerType === "mouse") setOpen(view.scene.current?.over(at[0]) ?? null); }} onPointerLeave={(e) => { if (e.pointerType === "mouse") setOpen(null); }}
          onClick={(e) => { if (!narrow && matchMedia("(hover: hover)").matches) return; const b = e.currentTarget.getBoundingClientRect(), id = view.scene.current?.over(e.clientX - b.left) ?? null; setOpen((o) => (o === id ? null : id)); }} />
      </div>
      <ul className={s.mixList}>
        {shown.map((m) => (
          <li key={m.id} onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(m.id); }} onPointerLeave={(e) => { if (e.pointerType === "mouse") setOpen(null); }} onFocus={() => setOpen(m.id)} onBlur={() => setOpen(null)}>
            <h3>{m.name}</h3>
            <p><span aria-hidden>{m.tickers.map((t) => <Logo key={t} t={t} size={26} />)}</span><span className={st.hidden}>{m.members.map((x) => x.name).join(", ")}, in equal parts</span></p>
            <a className={pill.quiet} href={`/?basket=${m.tickers.map((t) => `${t}:5`).join(",")}#rule`} onClick={(e) => follow(e, m.tickers)}><Goo ink="--seg-track" />Follow<span className={st.hidden}> {m.name}</span></a>
          </li>
        ))}
      </ul>
    </section>
  );
}
