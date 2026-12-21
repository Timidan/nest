"use client";

import { useEffect, useState } from "react";
import { Check, CheckCircle, CircleNotch, Copy } from "@phosphor-icons/react";
import { copy, TipProvider, Toaster, toast, walletError } from "../../ui";
import { builderSuffix } from "@/lib/chain";
import { LiveNotice, pill } from "../../design/directions/parts";
import { Logo } from "../../design/directions/shared";
import d from "../../design/directions/d4.module.css";
import f from "./pay.module.css";

type Sdk = typeof import("@base-org/account/browser");
const AMOUNT = /^\d+(\.\d{1,2})?$/;
const usdc = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A payment request: the address as a QR code and in full, which any wallet or exchange can pay on Base. A Base
 * Account can also pay it in one step, with Nest's builder code on the transaction. `qr` is drawn on the server. */
export function PayForm({ to, amount: asked, qr }: { to: string; amount?: string; qr: { size: number; path: string } }) {
  const [withBase, setWithBase] = useState(false);
  const [copied, setCopied] = useState(false);
  // USDC that reached the address since this page opened, from any wallet or exchange: the page notes the block it
  // opened at, then asks every 5 seconds what has arrived since.
  const [received, setReceived] = useState(0);
  useEffect(() => {
    let start: string | null = null;
    const poll = () => fetch(`/api/received?to=${to}${start ? `&from=${start}` : ""}`).then((r) => r.json())
      .then((r: { block?: string; received?: number }) => { if (!start) start = r.block ?? null; else if (typeof r.received === "number") setReceived(r.received); }).catch(() => {});
    poll();
    const t = setInterval(poll, 5_000);
    return () => clearInterval(t);
  }, [to]);
  const want = asked && AMOUNT.test(asked) ? Math.round(Number(asked) * 1e6) : 0;
  const [sdk, setSdk] = useState<Sdk | null>(null);
  const [amount, setAmount] = useState(asked && AMOUNT.test(asked) ? asked : "");
  const [state, setState] = useState<"idle" | "paying" | "confirming" | "paid" | "sent">("idle");
  // Loaded up front: an import awaited inside the click can get the wallet popup blocked on phones.
  useEffect(() => { import("@base-org/account/browser").then(setSdk).catch(() => toast("Unable to load Base Pay. Reload the page.")); }, []);
  const valid = AMOUNT.test(amount) && Number(amount) >= 0.01;
  const [paymentId, setPaymentId] = useState(""); // kept, so a payment that went out can be checked again

  // Ask Base what became of the payment, held against the amount and recipient this page asked for.
  const check = async (id: string) => {
    if (!sdk) return;
    setState("confirming");
    try {
      for (let i = 0; i < 30; i++) {
        const s = await sdk.getPaymentStatus({ id, expectedPayment: { amount, recipient: to as `0x${string}` } });
        if (s.status === "completed") return setState("paid");
        if (s.status === "failed") { setState("idle"); return toast(s.reason ?? "The payment failed on Base. Nothing was sent."); }
        await new Promise((r) => setTimeout(r, 2000));
      }
    } catch {}
    setState("sent");
  };

  const pay = async () => {
    if (!sdk || !valid) return;
    setState("paying");
    let id: string;
    try {
      const suffix = builderSuffix();
      ({ id } = await sdk.pay({ amount, to, ...(suffix !== "0x" ? { dataSuffix: suffix } : {}) }));
    } catch (e) {
      setState("idle");
      return toast(walletError(e));
    }
    // From here the payment has gone out: the Pay button never comes back, so it cannot be paid twice by mistake.
    setPaymentId(id);
    await check(id);
  };

  return (
    <TipProvider>
      <section className={`${d.card} ${f.card}`} aria-labelledby="pay-title">
        <h1 className={f.title} id="pay-title"><Logo t="USDC" size={22} />Pay in USDC on Base</h1>
        {asked && AMOUNT.test(asked) && <p className={f.figure}>{asked} <small>USDC</small></p>}
        {received > 0 && state !== "paid" && (
          <p className={f.state} role="status"><CheckCircle size={18} weight="fill" aria-hidden />
            Received {usdc(received / 1e6)} USDC{received < want ? ` of ${asked}` : ""}
          </p>
        )}
        <svg className={f.qr} viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`} shapeRendering="crispEdges" role="img" aria-label="QR code of the address">
          <rect x={-4} y={-4} width={qr.size + 8} height={qr.size + 8} fill="white" />
          <path d={qr.path} fill="black" />
        </svg>
        <p className={f.address}>{to}</p>
        <button type="button" className={`${pill.quiet} ${f.copy}`} onClick={async () => { await copy(to, "Address"); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
          {copied ? <Check size={18} weight="bold" aria-hidden /> : <Copy size={18} aria-hidden />}Copy address
        </button>
        <LiveNotice tone="warning" title="Send only USDC on Base. Other networks and tokens do not arrive." />
        {!withBase && state === "idle" ? (
          <button type="button" className={`${d.pill} ${d.cta} ${f.pay}`} onClick={() => setWithBase(true)}><span className={f.base} aria-hidden />Pay with a Base Account</button>
        ) : state === "paid" ? (
          <p className={`${f.state} ${f.done}`} role="status"><CheckCircle size={24} weight="fill" aria-hidden />Paid {amount} USDC</p>
        ) : state === "sent" ? (
          <div className={f.sent} role="status">
            <p>Sent {amount} USDC, not confirmed yet</p>
            <button type="button" className={pill.quiet} onClick={() => check(paymentId)}>Check again</button>
          </div>
        ) : (
          <>
            <label className={f.field}>
              <span>Amount</span>
              <span className={f.amount}>
                <Logo t="USDC" size={24} />
                <input
                  inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} aria-invalid={amount !== "" && !valid}
                  onChange={(e) => setAmount(e.target.value.replace(",", ".").trim())} disabled={state !== "idle"}
                />
                <small>USDC</small>
              </span>
              {amount !== "" && !valid && <span className={f.error}>Enter at least 0.01 USDC, up to two decimals.</span>}
            </label>
            <div className={f.presets} role="group" aria-label="Amount">
              {["10", "25", "50", "100"].map((v) => <button type="button" key={v} aria-pressed={amount === v} onClick={() => setAmount(v)} disabled={state !== "idle"}>${v}</button>)}
            </div>
            <button type="button" className={`${d.pill} ${d.cta} ${f.pay}`} onClick={pay} disabled={!sdk || !valid || state !== "idle"} data-loading={state !== "idle"}>
              {state === "idle" ? <><span className={f.base} aria-hidden />Pay with Base</> : <><CircleNotch className={f.spin} size={20} weight="bold" aria-hidden />{state === "paying" ? "Waiting for your wallet…" : "Confirming on Base…"}</>}
            </button>
          </>
        )}
      </section>
      <Toaster />
    </TipProvider>
  );
}
