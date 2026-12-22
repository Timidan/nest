"use client";

// The pay page, as the person paying sees it: who gets paid, how much, one button, and the address for anyone who sends
// from another wallet or an exchange. The real page (/pay/[address]) hands it Base Account's own kit and what has arrived
// on Base; the design page hands it stand-ins of the same shape (pay-sample.tsx), so what is tried there is what runs here.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { ArrowSquareOut, Check, CheckCircle, CircleNotch, Copy } from "@phosphor-icons/react";
import { builderSuffix } from "@/lib/chain";
import { copy, inApp, openOutside, phoneBrowser, toast, walletError } from "../../ui";
import { createSend } from "./block";
import { short, usd } from "./data";
import { Theme } from "./d4";
import { pill } from "./parts";
import { useSolid } from "./sections";
import { Logo, PayInput } from "./shared";
import d from "./d4.module.css";
import st from "./story.module.css";
import s from "./pay-request.module.css";

/** What a link asks for. `hidden` is a private link: neither a name nor the wallet behind it is known here. `asked` is in
 * dollars, 0 when the link leaves the amount open. `qr` is the address alone, drawn on the server. */
export type Asked = { to: string; name: string; hidden: boolean; asked: number; qr: { size: number; path: string } };
export type Kit = Pick<typeof import("@base-org/account/browser"), "pay" | "getPaymentStatus">;
/** What has arrived at an address after a block, in USDC base units, and the newest block; without a block, only that. */
export type Arrivals = (to: string, from: string | null) => Promise<{ block?: string; received?: number }>;

/** What the payer did last towards paying, and what had arrived by then: they copied the address, or asked a wallet, which
 * is `over` once its window closed without a payment or once the payment failed on Base. */
type Act = { by: "address" | "wallet"; before: number; over?: "closed" | "failed" };
/** What a tab remembers of a request, so a phone that drops the tab while a wallet is open loses nothing: the block it was
 * first opened at, what has arrived since, the amount typed, what the payer did last, and a payment that has gone out. A
 * day after the page was last open it is forgotten, unless that payment is still unconfirmed. */
type Kept = { at?: number; from?: string; seen?: number; typed?: number; act?: Act; sent?: { id: string; amount: string; paid?: boolean } };
const recall = (key: string): Kept => { try { const was: Kept = JSON.parse(sessionStorage.getItem(key) ?? "{}"); return Date.now() - (was.at ?? 0) < 864e5 || (was.sent && !was.sent.paid) ? was : {}; } catch { return {}; } };
const keep = (key: string, more: Kept) => { try { sessionStorage.setItem(key, JSON.stringify({ ...recall(key), ...more, at: Date.now() })); } catch { /* remembered only while the page is open */ } };

/** USDC that has reached the address since this link was first opened in this tab, from any wallet or exchange. */
function useArrived(to: string, key: string, arrivals: Arrivals) {
  const [units, setUnits] = useState(0), [round, setRound] = useState(0);
  useEffect(() => {
    let { from, seen = 0 } = recall(key), off = false;
    const opened = Date.now();
    const poll = () => { const since = from; arrivals(to, since ?? null).then((r) => {
      if (off || since !== from || !r.block) return;
      if (since) seen = Math.max(seen, r.received ?? 0); // never less than before: one of Base's nodes can be a little behind another
      else from = `${Number(r.block) - Math.floor((Date.now() - opened) / 200)}`; // the block the page opened in, also when Base could not be asked until later; one takes 0.2 s
      keep(key, { from, seen }); setUnits(seen);
    }).catch(() => {}); };
    setUnits(seen); poll();
    const t = setInterval(poll, 5_000);
    return () => { off = true; clearInterval(t); };
  }, [key, round]); // eslint-disable-line react-hooks/exhaustive-deps
  return [units, () => { keep(key, { from: undefined, seen: undefined }); setUnits(0); setRound((n) => n + 1); }] as const; // counting starts again at the block it is asked in
}

export function PayRequest({ to, name, hidden, asked, qr, sdk, arrivals, liquid = true }: Asked & { sdk: Kit | null; arrivals: Arrivals; liquid?: boolean }) {
  const theme = useContext(Theme), still = !!useReducedMotion(), solid = useSolid(), key = `nest.pay.${to}.${asked}`;
  const [outside, setOutside] = useState<string | null>(null); // the browser to open this in: another app's own cannot open Base Account
  const [state, setState] = useState<"idle" | "asking" | "confirming" | "slow" | "paid">("idle"), sent = useRef<Kept["sent"]>(undefined); // slow: after a minute Base has still not said what became of it
  const [act, setAct] = useState<Act>(), mark = (now?: Act) => { setAct(now); keep(key, { act: now }); };
  const [typed, setTyped] = useState(0), [copied, setCopied] = useState(false), [units, recount] = useArrived(to, key, arrivals);
  const amount = asked || typed, sum = usd(amount), who = hidden ? "" : name || short(to), idle = state === "idle", out = state === "confirming" || state === "slow";
  // Several people can pay one link at once, so money that arrives ends the page only for a payer who waits for it: one who
  // copied the address, whose page was lost while their wallet was open, or whose payment Base is slow to confirm. For
  // anyone else it is a line to read. What came before the payer did anything is not theirs, and no longer shown once they do.
  const came = units - (act?.before ?? 0), got = usd(came / 1e6), arrived = !!act && !act.over && (idle || state === "slow") && came >= Math.max(1e4, Math.round(amount * 1e6));
  const done = arrived || state === "paid", figure = arrived ? got : sum;
  const news = came < 1e4 || done || out || act?.over === "failed" ? "" : came < Math.round(asked * 1e6) ? `Received ${got} of ${sum}` : who ? `${who} received ${got}` : `${got} arrived`;
  const line = news || (!idle || !act ? "" : act.over === "failed" ? "The payment failed on Base. Nothing was sent." : act.by === "wallet" ? "Already approved? Wait for it to show here." : `Waiting for ${amount >= 0.01 ? sum : "your payment"}`);

  // Asks Base what became of the payment, held against the amount and recipient this page asked for, until Base knows.
  const check = async () => {
    const mine = sent.current!;
    setState("confirming");
    setTimeout(() => setState((now) => (now === "confirming" && sent.current === mine ? "slow" : now)), 60_000); // a timer, as an answer can take minutes
    for (let i = 0; sent.current === mine; i++) {
      try {
        const is = await sdk!.getPaymentStatus({ id: mine.id, telemetry: false, expectedPayment: { amount: mine.amount, recipient: to as `0x${string}` } });
        if (sent.current !== mine) return;
        if (is.status === "completed") { keep(key, { sent: { ...mine, paid: true } }); return setState("paid"); }
        if (is.status === "failed") { sent.current = undefined; keep(key, { sent: undefined }); mark({ by: "wallet", before: 0, over: "failed" }); return setState("idle"); }
      } catch { /* no answer this time */ }
      await new Promise((r) => setTimeout(r, i < 30 ? 2_000 : 10_000));
    }
  };
  const pay = async () => {
    if (!sdk || amount < 0.01 || !idle) return;
    const asks: Act = { by: "wallet", before: units };
    setState("asking"); mark(asks);
    try {
      const suffix = builderSuffix(), { id } = await sdk.pay({ amount: amount.toFixed(2), to, telemetry: false, ...(suffix !== "0x" ? { dataSuffix: suffix } : {}) });
      sent.current = { id, amount: amount.toFixed(2) };
    } catch (e) {
      // A wallet window that closes gives the same answer whether the payment was refused or had just been approved, so the
      // page says so beside the Pay button. What arrives now can be anyone's: it is a line to read, not the end.
      setState("idle"); mark({ ...asks, over: "closed" });
      if ((e as { code?: number } | null)?.code !== 4001) toast(walletError(e));
      return;
    }
    // From here the payment has gone out: the Pay button does not come back, also not after a reload, so it cannot be paid twice by mistake.
    keep(key, { sent: sent.current });
    await check();
  };
  const copyAddress = async () => {
    // A part that has come goes on counting. Marked also when the browser refuses to copy: they will do it by hand.
    if (idle && act?.by !== "address") mark({ by: "address", before: units < asked * 1e6 ? 0 : units });
    if (!await copy(to, "Address", true)) return;
    setCopied(true); setTimeout(() => setCopied(false), 1400);
  };
  const again = () => { sent.current = undefined; keep(key, { sent: undefined, typed: undefined }); mark(undefined); recount(); setTyped(0); setState("idle"); };
  useEffect(() => {
    const was = recall(key);
    if (inApp()) setOutside(phoneBrowser() ?? "your browser");
    setAct(was.act);
    if (!asked) setTyped(was.typed ?? 0);
    if (was.sent) { sent.current = was.sent; setState(was.sent.paid ? "paid" : "confirming"); }
    return () => { sent.current = undefined; }; // check() stops with the page
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sent.current || sent.current.paid) return;
    if (sdk) return void check();
    const late = setTimeout(() => setState("slow"), 15_000); // the kit did not load
    return () => clearTimeout(late);
  }, [sdk]); // eslint-disable-line react-hooks/exhaustive-deps

  const canvas = useRef<HTMLCanvasElement>(null), pool = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), stage = useRef<ReturnType<typeof createSend>>(null);
  useLayoutEffect(() => {
    try { stage.current = createSend(canvas.current!, pool.current); } catch { stage.current = null; } // decoration: a phone that cannot draw it still gets the page
    return () => stage.current?.stop();
  }, [solid]);
  useLayoutEffect(() => { stage.current?.show(done ? "paid" : out ? "sent" : state === "asking" ? "asking" : "idle", who || "Them", still); }, [state, done, out, who, still, solid]);
  useLayoutEffect(() => {
    const fit = () => stage.current?.fit(innerWidth <= 860 ? { t: 26, r: 14, b: 8, l: 14 } : { t: 40, r: 28, b: 40, l: 28 });
    fit(); const o = new ResizeObserver(fit); o.observe(box.current!); return () => o.disconnect();
  }, [theme, solid]);
  const feel = (e: React.PointerEvent, press = false) => { const b = canvas.current!.getBoundingClientRect(); stage.current?.touch(e.clientX - b.left, e.clientY - b.top, press); };

  // The payer reads this page, so the name in it is always who gets paid.
  const title = arrived ? (who ? `${who} received` : "Payment received") : state === "paid" ? `You paid${who && ` ${who}`}` : who ? `${out ? "Paying" : "Pay"} ${who}` : out ? "Paying" : asked || !idle ? "Amount to pay" : "Enter an amount to pay";
  const tell = line && <p className={news ? s.came : s.wait}>{news && <CheckCircle size={20} weight="fill" aria-hidden />}{line}</p>;
  return (
    <main className={s.main} id="content" tabIndex={-1}>
      <section className={s.ask} aria-labelledby="pay-title">
        <h1 id="pay-title" className={s.title} style={{ "--n": figure.length } as React.CSSProperties}>
          <span className={s.who}>{title}</span>
          {!asked && !done && idle
            ? <PayInput value={typed} onChange={(n) => { setTyped(n); keep(key, { typed: n }); }} label="Amount in dollars" className={s.figure} />
            : <b className={s.figure}>{figure}</b>}
        </h1>
        <p className={s.unit}><Logo t="USDC" size={22} />USDC</p>
        <p className={st.hidden} role="status">{done ? `${figure} confirmed on Base` : copied ? "Address copied" : state === "slow" ? "Base has not confirmed this payment yet" : state === "confirming" ? "Confirming on Base" : line || (state === "asking" ? "Waiting for your wallet" : "")}</p>

        <div className={s.how}>{done || state === "slow" ? (
          <div className={s.done}>
            {done ? <p className={s.came}><CheckCircle size={26} weight="fill" aria-hidden />Confirmed on Base</p>
              : <p className={s.wait}>Base has not confirmed this payment yet. Check your wallet before you pay again.</p>}
            <button type="button" className={pill.quiet} onClick={again}>Pay again</button>
          </div>
        ) : <>
          <div className={s.pay}>
            {outside
              ? <button type="button" className={`${d.pill} ${d.cta} ${s.go}`} onClick={openOutside}><ArrowSquareOut size={20} weight="bold" aria-hidden />Open in {outside} to pay</button>
              : <button type="button" className={`${d.pill} ${d.cta} ${s.go}`} disabled={!sdk || amount < 0.01} aria-disabled={!idle} data-loading={!idle} onClick={pay}>
                {idle ? <><span className={s.base} aria-hidden />Pay with Base</> : <><CircleNotch className={s.spin} size={20} weight="bold" aria-hidden />{out ? "Confirming on Base…" : "Waiting for your wallet…"}</>}
              </button>}
            {state === "asking" && <p>Wallet window closed? <button type="button" className={s.redo} onClick={() => { mark({ ...act!, over: "closed" }); location.reload(); }}>Start again</button></p>}
            {act?.by === "wallet" && tell}
          </div>
          {!out && <div className={s.other}>
            <svg className={s.qr} viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`} shapeRendering="crispEdges" role="img" aria-label="QR code of the address"><rect x={-4} y={-4} width={qr.size + 8} height={qr.size + 8} fill="white" /><path d={qr.path} fill="black" /></svg>
            <div>
              <p>Or send USDC to this address, on Base only</p>
              <p className={s.address}>{to.slice(0, 21)}<wbr />{to.slice(21)}</p>
              <button type="button" className={pill.quiet} aria-label="Copy address" onClick={copyAddress}>{copied ? <Check size={18} weight="bold" aria-hidden /> : <Copy size={18} aria-hidden />}Copy</button>
              {act?.by !== "wallet" && tell}
            </div>
          </div>}
        </>}</div>
      </section>
      <div className={s.stage} ref={box}><canvas ref={canvas} aria-hidden onPointerDown={(e) => feel(e, true)} onPointerMove={(e) => feel(e)} />{liquid && <canvas ref={pool} className={s.pool} aria-hidden />}</div>
    </main>
  );
}
