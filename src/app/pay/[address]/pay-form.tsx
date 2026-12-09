"use client";

import { useEffect, useState } from "react";
import { Check, CheckCircle, CircleNotch, Copy } from "@phosphor-icons/react";
import { copy, Notice, TipProvider, Toaster, TokenIcon, toast, Usdc, walletError } from "../../ui";
import { builderSuffix } from "@/lib/chain";

type Sdk = typeof import("@base-org/account/browser");
const AMOUNT = /^\d+(\.\d{1,2})?$/;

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
      <section className="panel pay-card" aria-labelledby="pay-title">
        <div className="panel-head">
          <h1 className="t-title with-token" id="pay-title"><TokenIcon ticker="USDC" size={20} />Pay in USDC on Base</h1>
          {asked && AMOUNT.test(asked) && <span className="t-stat">{asked} USDC</span>}
        </div>
        {received > 0 && state !== "paid" && (
          <p className="state-line" role="status"><CheckCircle className="icon" size={18} weight="fill" aria-hidden />
            Received <Usdc value={received / 1e6} size={16} />{received < want ? ` of ${asked}` : ""}
          </p>
        )}
        <svg className="pay-qr" viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} shapeRendering="crispEdges" role="img" aria-label="QR code of the address">
          <path d={qr.path} fill="currentColor" />
        </svg>
        <div className="pay-address">
          <code>{to}</code>
          <button className="btn btn-secondary" onClick={async () => { await copy(to, "Address"); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
            {copied ? <Check className="icon" size={18} weight="bold" aria-hidden /> : <Copy className="icon" size={18} weight="bold" aria-hidden />}Copy address
          </button>
        </div>
        <Notice tone="warning" title="Send only USDC on Base. Other networks and tokens do not arrive." />
        {!withBase && state === "idle" ? (
          <button className="btn btn-primary" onClick={() => setWithBase(true)}><TokenIcon ticker="BASE" size={16} />Pay with a Base Account</button>
        ) : state === "paid" ? (
          <p className="state-line" role="status"><CheckCircle className="icon" size={18} weight="fill" aria-hidden />Paid {amount} USDC</p>
        ) : state === "sent" ? (
          <div className="stack-s" role="status">
            <p className="t-body-sm">Sent {amount} USDC, not confirmed yet</p>
            <div><button className="btn btn-secondary btn-s" onClick={() => check(paymentId)}>Check again</button></div>
          </div>
        ) : (
          <>
            <label className="field">
              <span className="t-label">Amount</span>
              <span className="pay-amount">
                <TokenIcon ticker="USDC" size={22} />
                <input
                  inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} aria-invalid={amount !== "" && !valid}
                  onChange={(e) => setAmount(e.target.value.replace(",", ".").trim())} disabled={state !== "idle"}
                />
                <span className="muted">USDC</span>
              </span>
              {amount !== "" && !valid && <span className="error">Enter at least 0.01 USDC, up to two decimals.</span>}
            </label>
            <div className="track" role="group" aria-label="Amount">
              {["10", "25", "50", "100"].map((v) => <button key={v} aria-pressed={amount === v} onClick={() => setAmount(v)} disabled={state !== "idle"}>${v}</button>)}
            </div>
            <button className="btn btn-primary" onClick={pay} disabled={!sdk || !valid || state !== "idle"} data-loading={state !== "idle"}>
              {state === "idle" ? <><TokenIcon ticker="BASE" size={16} />Pay with Base</> : <><CircleNotch className="icon spin" size={18} weight="bold" aria-hidden />{state === "paying" ? "Waiting for your wallet…" : "Confirming on Base…"}</>}
            </button>
          </>
        )}
      </section>
      <Toaster />
    </TipProvider>
  );
}
