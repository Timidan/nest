"use client";

import { useContext, useState } from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { Check, Fingerprint, Play } from "@phosphor-icons/react";
import { type Step } from "./ui";
import { Logo } from "./design/directions/shared";
import { LiveNotice, LiveSheet, pill } from "./design/directions/parts";
import { Theme } from "./design/directions/d4";
import type { Rehearsal as Result } from "@/lib/rehearse";
import { STOCKS } from "@/lib/stocks";
import d from "./design/directions/d4.module.css";
import sh from "./design/directions/shared.module.css";
import a from "./app-parts.module.css";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const nameOf = (t: string) => (STOCKS.find((s) => s.ticker === t)?.name ?? t).replace(/,? (Inc\.?|Corporation|PBC|Corp\.?)$/i, "");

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
  const theme = useContext(Theme); // it opens over the rule sheet: edged as the layer on top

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
              <span className={a.legs}>
                {result.legs.map((l) => {
                  const off = l.ref ? (l.price - l.ref) / l.ref : null;
                  return (
                    <span key={l.ticker} className={a.leg}>
                      <Logo t={l.ticker} size={22} />
                      <b>{nameOf(l.ticker)}: {l.tokens.toFixed(5)} tokens for {usd(l.usdcIn)}</b>
                      <small>{usd(l.price)} each{off !== null && <>, Chainlink says {usd(l.ref!)} ({off >= 0 ? "+" : "−"}{Math.abs(off * 100).toFixed(2)}%)</>}</small>
                    </span>
                  );
                })}
              </span>
            ),
          },
          { label: "Stock would land in your wallet", state: "done" }];

  return (
    <>
      <Tooltip.Root>
        <Tooltip.Trigger render={<button type="button" className={`${pill.quiet} ${a.quiet} ${a.try}`} onClick={run} disabled={!rule.picked.length} />}>
          <Play size={14} weight="fill" aria-hidden />Try it on Base
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner sideOffset={8} className={sh.pos}>
            <Tooltip.Popup className={sh.tip}>Simulated at live prices. Nothing is sent.</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
      <Theme.Provider value={`${theme} ${a.nested}`}>
        <LiveSheet open={open} onClose={() => setOpen(false)} title={account ? "Your next payment, rehearsed" : "A payment, rehearsed"}
          foot={onSignIn && result ? (
            <button type="button" className={`${pill.main} ${a.main}`} onClick={() => { setOpen(false); onSignIn(); }}><Fingerprint size={18} weight="bold" aria-hidden />{unavailable ? "Sign in and set your rule" : "Sign in to make it real"}</button>
          ) : undefined}>
          <p className={a.lede}>Nothing is sent.</p>
          <ol className={`${d.steps} ${a.steps}`} aria-live="polite">
            {steps.map((st) => (
              <li key={st.label} data-done={st.state === "done" || undefined} data-doing={st.state === "doing" || undefined}>
                <span className={d.tick}><Check size={12} weight="bold" aria-hidden /></span>
                <span>{st.label}{st.detail && (typeof st.detail === "string" ? <small>{st.detail}</small> : st.detail)}</span>
                <b className={a.stepWord} data-wait={st.state === "doing" || undefined}>{st.state === "doing" ? "Running" : st.state === "skipped" ? "Skipped" : ""}</b>
              </li>
            ))}
          </ol>
          {error && <LiveNotice tone="warning" title={error} action={<button type="button" className={a.textBtn} onClick={run}>Retry</button>} />}
          {result && !("skipped" in result) && <p className={a.note}>Base block {result.block.toLocaleString("en-US")}. Nest pays the network fee.</p>}
          {result && unavailable && <p className={a.lede}>{unavailable}</p>}
        </LiveSheet>
      </Theme.Provider>
    </>
  );
}
