"use client";

// The pay page as a client would see it (#0-pay, design page only): who is asking and how much, then the two ways to pay
// that work today. Nothing here sends money; the buttons play the states the real page goes through.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { ArrowCounterClockwise, Check, CheckCircle, CircleNotch, Copy } from "@phosphor-icons/react";
import { encode } from "uqr";
import { createSend } from "./block";
import { SAMPLE, short, usd } from "./data";
import { ModelCtx, Page, SAMPLE_MODEL, useFlip } from "./d4";
import { LiveNotice, pill } from "./parts";
import { Logo, PayInput, Seg } from "./shared";
import d from "./d4.module.css";
import f from "../../pay/[address]/pay.module.css";
import st from "./story.module.css";
import s from "./pay-request.module.css";

const LINKS = [["named", "With a name"], ["private", "Private link"], ["open", "No amount set"]] as const;
const WAYS = [["base", "Base Account"], ["other", "Other wallet or exchange"]] as const;
type State = "idle" | "asking" | "sent" | "paid";

export function PayRequest({ depth, liquid = true }: { depth: 0 | 1 | 2; liquid?: boolean }) {
  const { dark, flip } = useFlip(), still = !!useReducedMotion();
  const [link, setLink] = useState<(typeof LINKS)[number][0]>("named"), [way, setWay] = useState<(typeof WAYS)[number][0]>("base");
  const [state, setState] = useState<State>("idle"), [typed, setTyped] = useState(0), [copied, setCopied] = useState(false);
  const who = link === "private" ? null : "Kora Studio", amount = link === "open" ? typed : 1500, sum = usd(amount);
  const canvas = useRef<HTMLCanvasElement>(null), pool = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), stage = useRef<ReturnType<typeof createSend>>(null);
  const qr = useMemo(() => { const { size, data } = encode(SAMPLE, { border: 0, ecc: "M" }); return { size, path: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("") }; }, []);

  useLayoutEffect(() => { const it = createSend(canvas.current!, pool.current); stage.current = it; return () => it.stop(); }, []);
  useLayoutEffect(() => { stage.current!.show(state, who ?? "Them", still); }, [state, who, still]);
  useLayoutEffect(() => {
    const fit = () => stage.current!.fit(innerWidth <= 720 ? { t: 26, r: 14, b: 8, l: 14 } : { t: 40, r: 28, b: 40, l: 28 });
    fit(); const o = new ResizeObserver(fit); o.observe(box.current!); return () => o.disconnect();
  }, [dark, depth]);
  useEffect(() => { // the sample's own timing: the wallet answers, then Base confirms
    if (state !== "asking" && state !== "sent") return;
    const t = setTimeout(() => setState(state === "asking" ? "sent" : "paid"), state === "asking" ? 1300 : 2000);
    return () => clearTimeout(t);
  }, [state]);
  const restart = () => setState("idle");
  const feel = (e: React.PointerEvent, press = false) => { const b = canvas.current!.getBoundingClientRect(); stage.current!.touch(e.clientX - b.left, e.clientY - b.top, press); };

  return (
    <ModelCtx.Provider value={{ ...SAMPLE_MODEL, header: { nav: <></>, right: <></> } }}>
      <div className={s.wide}>
        <Page dark={dark} flip={flip} depth={depth} ground="plain" landing foot={false}>
          <main className={s.main} id="content" tabIndex={-1}>
            <section className={s.ask} aria-labelledby="pr-title">
              <h1 id="pr-title" className={s.title}>
                <span className={s.who}>{who && <i aria-hidden>KS</i>}{state === "paid" ? `You paid${who ? ` ${who}` : ""}` : who ? `${who} asks for` : "You are asked for"}</span>
                {link === "open" && state === "idle"
                  ? <PayInput value={typed} onChange={setTyped} label="Amount in dollars" className={s.figure} />
                  : <b className={s.figure}>{sum}</b>}
              </h1>
              <p className={s.where}><Logo t="USDC" size={22} />USDC on Base{who && <span>Name set by the owner of {short(SAMPLE)}</span>}</p>

              {state === "paid" ? (
                <div className={s.done} role="status">
                  <p><CheckCircle size={26} weight="fill" aria-hidden />Confirmed on Base</p>
                  <button type="button" className={pill.quiet} onClick={restart}><ArrowCounterClockwise size={16} aria-hidden />Play again</button>
                </div>
              ) : <>
                <Seg label="How to pay" value={way} onChange={(w) => { setWay(w); restart(); }} options={WAYS} className={s.ways} />
                {way === "base" ? (
                  <div className={s.pay}>
                    <button type="button" className={`${d.pill} ${d.cta} ${f.pay}`} disabled={amount < 0.01 || state !== "idle"} data-loading={state !== "idle"} onClick={() => setState("asking")}>
                      {state === "idle" ? <><span className={f.base} aria-hidden />{amount >= 0.01 ? `Pay ${sum}` : "Enter an amount"}</> : <><CircleNotch className={f.spin} size={20} weight="bold" aria-hidden />{state === "asking" ? "Waiting for your wallet…" : "Confirming on Base…"}</>}
                    </button>
                    <p>Pays with a passkey. Nothing to install.</p>
                  </div>
                ) : (
                  <div className={s.other}>
                    <svg className={s.qr} viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`} shapeRendering="crispEdges" role="img" aria-label="QR code of the address"><rect x={-4} y={-4} width={qr.size + 8} height={qr.size + 8} fill="white" /><path d={qr.path} fill="black" /></svg>
                    <div>
                      <p className={s.address}>{SAMPLE}</p>
                      <button type="button" className={pill.quiet} onClick={() => { navigator.clipboard?.writeText(SAMPLE).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>{copied ? <Check size={18} weight="bold" aria-hidden /> : <Copy size={18} aria-hidden />}{copied ? "Copied" : "Copy address"}</button>
                    </div>
                    <LiveNotice tone="warning" title="Send only USDC on Base. Other networks and tokens do not arrive." />
                    <p className={s.wait} role="status">{state === "sent" ? "Confirming on Base…" : `Waiting for ${amount >= 0.01 ? sum : "your payment"}`}{state === "idle" && <button type="button" onClick={() => setState("sent")}>Show it arriving</button>}</p>
                  </div>
                )}
              </>}
            </section>
            <div className={s.stage} ref={box}><canvas ref={canvas} aria-hidden onPointerDown={(e) => feel(e, true)} onPointerMove={(e) => feel(e)} />{liquid && <canvas ref={pool} className={s.pool} aria-hidden />}</div>
          </main>
          <div className={s.sample}><span>Sample link, nothing is sent</span><div className={st.track} role="group" aria-label="Kind of link">{LINKS.map(([id, text]) => <button key={id} type="button" aria-pressed={link === id} onClick={() => { setLink(id); restart(); }}>{text}</button>)}</div></div>
        </Page>
      </div>
    </ModelCtx.Provider>
  );
}
