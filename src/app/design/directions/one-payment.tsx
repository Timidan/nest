"use client";

// The landing, told by one payment. The block on the stage (block.ts, drawn as a liquid by liquid.ts) is that payment: it is what the controls cut, what the scroll walks through the four steps, and where the figures are read.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { Play } from "@phosphor-icons/react";
import { createStage, type Stage } from "./block";
import { usd } from "./data";
import { Goo } from "./goo";
import { ModelCtx, Page, Picks, SAMPLE_MODEL, Theme, useFlip, type LiveModel } from "./d4";
import { LIMITS } from "@/lib/rules";
import { pill } from "./parts";
import { Connect, Logo, nameOf, PayInput, useRule } from "./shared";
import { SplitBar } from "./split-bar";
import { Guarded, Mixes, Replay, useSolid } from "./sections";
import { Close, fig, held, named, ordered, START, sums, TAG, useDraft } from "./story";
import d from "./d4.module.css";
import st from "./story.module.css";
import s from "./one-payment.module.css";

const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** Where the scroll is on the stage's clock, and the step being told (-1 at the top). The page opens on the finished
 * payment; on the way to the first step it runs back to the empty floor, then each step's words reach the middle of the
 * space beside (on a phone, under) the stage with their moment on it. */
function clockAt(steps: HTMLElement, top: number, still: boolean): [clock: number, step: number] {
  const line = top + (innerHeight - top) / 2, mids = [...steps.children].map((li) => { const b = li.lastElementChild!.getBoundingClientRect(); return b.top + b.height / 2; });
  const first = mids[0] + scrollY - line; // how far the page scrolls before the first step is in the middle
  if (scrollY < first) { const k = clamp((scrollY / first - 0.12) / 0.7); return [still ? (k < 0.5 ? 3 : 0) : 3 * (1 - k), k < 0.6 ? -1 : 0]; }
  const i = mids.findLastIndex((m) => m <= line);
  if (i >= mids.length - 1) return [3, mids.length - 1];
  const at = (line - mids[i]) / (mids[i + 1] - mids[i]), k = clamp((at - 0.18) / 0.64);
  return [i + (still ? Math.round(k) : k), i + Math.round(at)];
}

/** On the design page it is a sample with its own theme switch; the real landing gives it its sign-in (`cta`), the header's
 * right side and links, its footer, and the page's light or dark. */
export function OnePayment({ depth = 1, liquid = true, dark: shown, onFlip, cta, header, foot }: {
  depth?: 0 | 1 | 2; liquid?: boolean; dark?: boolean; onFlip?: (e: React.MouseEvent) => void; cta?: LiveModel["cta"]; header?: LiveModel["header"]; foot?: React.ReactNode;
}) {
  const own = useFlip(), [dark, flip] = shown !== undefined && onFlip ? [shown, onFlip] : [own.dark, own.flip], still = !!useReducedMotion(), solid = useSolid();
  const model: LiveModel = cta ? { ...SAMPLE_MODEL, cta, header, foot } : SAMPLE_MODEL;
  const rule = useRule(START.limit, START), { plan } = rule, legs = ordered(plan.legs).filter((l) => l.usd > 0), sum = sums(rule);
  const canvas = useRef<HTMLCanvasElement>(null), pool = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), steps = useRef<HTMLOListElement>(null), stage = useRef<Stage>(null);
  const [on, setOn] = useState(-1); // the step being told; -1 while the page is at its top
  const key = JSON.stringify([rule.pay, rule.keep, sum.kept, legs.map((l) => [l.t, l.usd])]);

  useLayoutEffect(() => {
    const it = createStage(canvas.current!, pool.current); stage.current = it;
    return () => it.stop();
  }, [solid]);
  useDraft(rule, !!cta);
  useLayoutEffect(() => { // its size, and the page's colours
    const el = box.current!, fit = () => { const phone = innerWidth <= 720; stage.current!.fit(phone ? { t: 14, r: 16, b: 30, l: 16 } : { t: 96, r: 36, b: 104, l: 36 }); };
    fit();
    const o = new ResizeObserver(fit); o.observe(el);
    return () => o.disconnect();
  }, [dark, depth, solid]);
  useLayoutEffect(() => { stage.current!.options({ still, grip: on < 0 }); }, [still, on, solid]);
  useLayoutEffect(() => { stage.current!.set({ pay: rule.pay, kept: sum.kept, rule: 1 - rule.keep / 100, buys: legs.map((l) => ({ t: l.t, name: nameOf(l.t), usd: l.usd })) }); }, [key, solid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let away = false; // the scroll has the clock once it leaves the top, and gives it back there
    const read = () => {
      const phone = innerWidth <= 720, top = scrollY < 40, [t, step] = clockAt(steps.current!, phone ? box.current!.getBoundingClientRect().bottom : 0, still);
      if (!top || away) stage.current!.scroll(top ? 3 : t);
      away = !top;
      setOn(top ? -1 : step);
    };
    read();
    addEventListener("scroll", read, { passive: true }); addEventListener("resize", read);
    return () => { removeEventListener("scroll", read); removeEventListener("resize", read); };
  }, [still, solid]);

  const grip = useRef<{ from: number; keep: number; x: number; y: number; on: boolean } | null>(null); // a finger takes hold only once it moves sideways, so a swipe up the page leaves the split alone
  const point = (e: React.PointerEvent) => { const b = canvas.current!.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const; };
  const hold = () => stage.current?.hold(true), release = () => stage.current?.hold(false);
  const drop = () => { if (grip.current?.on) release(); grip.current = null; };
  const said = `${fig(sum.kept)} stays as USDC${sum.invest > 0 ? ` · ${fig(sum.invest)} would buy ${named(legs.map((l) => l.t))}` : ""}`;
  const walk = [
    ["Sign your rule", <>Keep {rule.keep}%, invest {100 - rule.keep}% in {named(legs.map((l) => l.t))}, at most {usd(rule.limit, 0)} a week. You sign it once.</>],
    ["A client pays your link", <>{fig(rule.pay)} lands in your own wallet, as USDC on Base.</>],
    ["Your rule cuts it", <>{fig(sum.kept)} stays as USDC and {fig(sum.invest)} is set aside to invest.{plan.capped && <> The weekly limit holds back {fig(held(rule))}.</>}</>],
    ["The stocks land in your wallet", <>{legs.length <= 2 ? legs.map((l) => `${fig(l.usd)} of ${nameOf(l.t)}`).join(" and ") : `${legs.length} stocks for ${fig(sum.invest)}`}, a few minutes later. Hold, send or sell them any time.</>],
  ] as const;

  return (
    <ModelCtx.Provider value={model}>
      <div className={s.wide}>
        <Page dark={dark} flip={flip} depth={depth} ground="plain" landing foot={false} live={!!cta}>
          <main className={s.main} id="content" tabIndex={-1}>
            <div className={s.pitch}>
              <h1>Your pay lands here and invests itself.</h1>
              <p>Get paid in USDC on Base. Part of every payment buys the stocks you pick, straight into your own wallet.</p>
            </div>
            <div className={s.stage} ref={box} data-top={on < 0 || undefined}>
              <canvas ref={canvas} aria-hidden
                onPointerDown={(e) => { stage.current!.touch(...point(e), true); if (on >= 0 || e.button) return; const from = stage.current!.grab(...point(e)); if (from === null) return; const now = e.pointerType !== "touch"; grip.current = { from, keep: rule.keep, x: e.clientX, y: e.clientY, on: now }; e.currentTarget.setPointerCapture(e.pointerId); if (now) hold(); }}
                onPointerMove={(e) => {
                  stage.current!.touch(...point(e)); const g = grip.current, at = stage.current!.grab(...point(e), !!g);
                  if (!g) { e.currentTarget.style.cursor = at === null || on >= 0 ? "" : "grab"; return; }
                  if (!g.on) { const dx = Math.abs(e.clientX - g.x); if (dx < 6 || dx < Math.abs(e.clientY - g.y)) return; g.on = true; hold(); }
                  if (at !== null) rule.setKeep(Math.min(95, Math.max(20, Math.round((g.keep - (at - g.from) * 100) / 5) * 5)));
                }}
                onPointerUp={drop} onPointerCancel={drop} />
              {liquid && <canvas ref={pool} className={s.pool} aria-hidden />}
              <div className={s.play}>
                <button type="button" className={pill.quiet} onClick={() => stage.current?.play()} tabIndex={on < 0 ? 0 : -1}><Goo ink="--seg-track" /><Play size={14} weight="fill" aria-hidden /><b>Play the payment</b></button>
                <span>{TAG}</span>
              </div>
            </div>
            <section className={s.rule} id="rule" aria-label="Try a payment">
              <div className={s.line}>
                <p className={s.pay}>If <PayInput value={rule.pay} onChange={rule.setPay} label="Payment to try, in dollars" className={d.tryInput} /> lands</p>
                <div className={s.limit}><span id="op-limit">Most per week</span>
                  <div className={st.track} role="group" aria-labelledby="op-limit"><Goo ink="--tab-on" parts="[aria-pressed=true]" flow />{LIMITS.map((n) => <button key={n} type="button" aria-pressed={rule.limit === n} onClick={() => rule.setLimit(n)}>{usd(n, 0)}</button>)}</div>
                </div>
              </div>
              <div className={s.split}>
                <span><span>Keep {rule.keep}%</span><span className={d.inv}>Invest {100 - rule.keep}%</span></span>
                <SplitBar jelly keep={rule.keep} setKeep={rule.setKeep} weights={rule.weights} label="Share of each payment kept as USDC"
                  input={{ onPointerDown: hold, onPointerUp: release, onPointerCancel: release, onBlur: release, onKeyUp: release, onKeyDown: (e) => { if (/^(Arrow|Page|Home|End)/.test(e.key)) hold(); } }} />
              </div>
              <Picks weights={rule.weights} toggle={rule.toggle} row={6} />
              <output className={s.said}>{said}{plan.capped && <small>The weekly limit holds back {fig(held(rule))}</small>}</output>
              <div className={s.start}>
                {cta ? <button type="button" className={`${d.pill} ${d.cta}`} onClick={cta.onClick} disabled={cta.busy}><Goo />{cta.label}</button>
                  : <Theme.Consumer>{(theme) => <Connect theme={theme} className={`${d.pill} ${d.cta}`}><Goo />Connect wallet</Connect>}</Theme.Consumer>}
                <span>{cta?.note ?? "Sign in with a Base Account passkey. Nothing to install."}</span>
              </div>
            </section>
            <h2 className={st.hidden} id="op-how">The same payment, step by step</h2>
            <ol className={s.walk} ref={steps} aria-labelledby="op-how">
              {walk.map(([title, text], i) => (
                <li key={title} id={i ? undefined : "how"} data-on={on === i || undefined}><span aria-hidden>{i + 1}</span><div><h3>{title}</h3><p>{text}</p></div></li>
              ))}
            </ol>
          </main>
          <div className={st.below}>
            <ul className={`${st.part} ${s.with}`} aria-label="Built with">
              <li><Logo t="BASE" size={22} />Runs on Base</li><li><Logo t="COINBASE" size={22} />Stock tokens by Coinbase</li>
              <li><Logo t="AERODROME" size={22} />Swaps on Aerodrome</li><li><Logo t="CHAINLINK" size={22} />Prices from Chainlink</li>
            </ul>
            <Guarded rule={rule} liquid={liquid} look={`${dark}`} /><Replay liquid={liquid} look={`${dark}`} /><Mixes rule={rule} liquid={liquid} look={`${dark}`} /><Close />
          </div>
        </Page>
      </div>
    </ModelCtx.Provider>
  );
}
