"use client";

import { useState } from "react";
import { Fingerprint, Play } from "@phosphor-icons/react";
import { Notice, Sheet, Steps, Tip, TokenIcon, type Step } from "./ui";
import type { Rehearsal as Result } from "@/lib/rehearse";
import { STOCKS } from "@/lib/stocks";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const nameOf = (t: string) => STOCKS.find((s) => s.ticker === t)?.name ?? t;

/**
 * Runs one payment through the rule on Base's live state and shows what it buys: Nest's contract, the real pools and
 * the Chainlink prices at that block. Signed in, it starts from what the wallet already holds. Nothing is sent.
 */
export function Rehearsal({ rule, amount, account, spent, unavailable, onSignIn }: {
  rule: { keep: number; picked: string[]; weights: Record<string, number>; limit: number };
  amount: number; account?: string; spent?: number; onSignIn?: () => void;
  unavailable?: string; // why a real payment cannot be invested yet, said in place of the invitation to make it real
}) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Result | null>(null); // null while it runs
  const [error, setError] = useState("");

  const run = async () => {
    setOpen(true);
    setResult(null);
    setError("");
    let why = "Unable to reach Base right now. Try again."; // only the server's own words replace this, never a raw network error
    try {
      const res = await fetch("/api/rehearse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount, ...rule, account, spent }) });
      const body = await res.json();
      if (!res.ok) { why = body.error ?? why; throw new Error(); }
      setResult(body);
    } catch {
      setError(why);
    }
  };

  const lands: Step = { label: "Would land in your wallet", detail: `${usd(amount)} USDC`, state: "done" };
  const steps: Step[] = !result
    ? error ? [] : [{ label: `Running a ${usd(amount)} payment on Base`, detail: `Keep ${rule.keep}% · invest ${100 - rule.keep}%`, state: "doing" }]
    : "skipped" in result
      ? [lands, { label: "Would not be invested", detail: result.skipped, state: "skipped" }]
      : [lands, { label: "Would be split by your rule", state: "done", detail: `Keep ${usd(result.kept)} · invest ${usd(result.invested)}${result.invested + 0.005 < (amount * (100 - rule.keep)) / 100 ? " (what is left of your weekly limit)" : ""}` },
          {
            label: "Would buy on Aerodrome", state: "done",
            detail: (
              <ul className="legs">
                {result.legs.map((l) => {
                  const off = l.ref ? (l.price - l.ref) / l.ref : null;
                  return (
                    <li key={l.ticker}>
                      <Tip label={nameOf(l.ticker)}><span tabIndex={0} aria-label={nameOf(l.ticker)}><TokenIcon ticker={l.ticker} size={22} /></span></Tip>
                      <span className="t-data">{l.tokens.toFixed(5)} tokens for {usd(l.usdcIn)}</span>
                      <span className="t-meta">{usd(l.price)} each{off !== null && <>, Chainlink says {usd(l.ref!)} ({off >= 0 ? "+" : "−"}{Math.abs(off * 100).toFixed(2)}%)</>}</span>
                    </li>
                  );
                })}
              </ul>
            ),
          },
          { label: "Stock would land in your wallet", state: "done" }];

  return (
    <>
      <Tip label="Simulated at live prices. Nothing is sent.">
        <button className="btn btn-secondary btn-s" onClick={run} disabled={!rule.picked.length}>
          <Play className="icon" size={14} weight="fill" aria-hidden />Try it on Base
        </button>
      </Tip>
      <Sheet open={open} onOpenChange={setOpen} title={account ? "Your next payment, rehearsed" : "A payment, rehearsed"}>
        <p className="t-body-sm">Nothing is sent.</p>
        <div aria-live="polite"><Steps steps={steps} /></div>
        <div className="sheet-foot">
          {error && <Notice tone="warning" title={error} action={<button className="link-btn" onClick={run}>Retry</button>} />}
          {result && !("skipped" in result) && (
            <p className="t-body-sm">
              Base block {result.block.toLocaleString("en-US")}. Nest pays the network fee.
            </p>
          )}
          {result && unavailable && <p className="t-body-sm">{unavailable}</p>}
          {onSignIn && result && <button className="btn btn-primary" onClick={() => { setOpen(false); onSignIn(); }}><Fingerprint className="icon" size={18} weight="bold" aria-hidden />{unavailable ? "Sign in and set your rule" : "Sign in to make it real"}</button>}
        </div>
      </Sheet>
    </>
  );
}
