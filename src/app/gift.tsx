"use client";

// Gift boxes, in the app: the gift link's page, the three steps that lead a new user to it, the Claim button under
// their address, and the box opening. The amount is drawn on the server (src/lib/gift.ts); the reels only show it.
import { useEffect, useRef, useState } from "react";
import { ArrowSquareOut, Check, Gift } from "@phosphor-icons/react";
import { Notice, Sheet, toast, TokenIcon } from "./ui";
import { BASESCAN } from "@/lib/chain";

export const GIFT_KEY = "nest.gift";
export const GIFT_CODE = /^[2-9A-HJ-NP-Z]{8}$/;
type State = { state: "open" | "claimed" | "unknown" | "empty"; left: number; open?: boolean; amount?: number; sent?: boolean; tx?: string | null };
const readState = async (code: string): Promise<State> => (await fetch(`/api/gift?code=${code}`)).json();
const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A gift box, drawn in Nest's lines. The lid lifts when it opens. */
export function GiftBox({ open = false, size = 120 }: { open?: boolean; size?: number }) {
  return (
    <svg className="gift-box" data-open={open || undefined} width={size} height={size} viewBox="0 0 120 120" aria-hidden>
      <g className="gift-lid">
        <rect x="16" y="38" width="88" height="20" rx="2" />
        <path className="gift-bow" d="M60 38c-8-14-26-16-24-4 1 6 14 6 24 4zm0 0c8-14 26-16 24-4-1 6-14 6-24 4z" />
        <rect className="gift-ribbon" x="55" y="38" width="10" height="20" />
      </g>
      <rect x="22" y="58" width="76" height="48" rx="2" />
      <rect className="gift-ribbon" x="55" y="58" width="10" height="48" />
    </svg>
  );
}

/** /gift/<code>: what the gift is and the one button that starts claiming it in the app. */
export function GiftIntro({ code }: { code: string }) {
  const [s, setS] = useState<State | null>(null);
  useEffect(() => { readState(code).then(setS).catch(() => setS({ state: "unknown", left: 0 })); }, [code]);
  const start = () => { localStorage.setItem(GIFT_KEY, code); location.assign(`/app?gift=${code}`); };
  return (
    <section className="gift-intro">
      <GiftBox open={s?.state === "claimed"} size={140} />
      {!s ? <p className="t-body-sm"> </p> : s.state === "open" ? (
        <>
          <h1 className="t-display">A USDC gift from Nest</h1>
          <p className="t-lead">Make your Nest wallet, set your rule, then open the box. What&rsquo;s inside lands in your wallet and is invested your way.</p>
          {s.open === false
            ? <Notice title="Gifts open soon. Keep this link." />
            : <button className="btn btn-primary" onClick={start}><Gift className="icon" size={18} weight="bold" aria-hidden />Claim your gift</button>}
          <p className="t-meta">One gift per person. Not available in the US.</p>
        </>
      ) : s.state === "claimed" ? (
        <>
          <h1 className="t-display">This gift has been opened</h1>
          {s.amount !== undefined && <p className="t-lead">It held <strong>{s.amount.toFixed(2)} USDC</strong>.{s.tx ? " It has landed." : " It is on its way."}</p>}
          {s.tx && <a className="link" href={`${BASESCAN}/tx/${s.tx}`} target="_blank" rel="noopener noreferrer">View on Basescan <ArrowSquareOut className="icon" size={14} aria-hidden /></a>}
          <a className="btn btn-secondary" href="/app">Open Nest</a>
        </>
      ) : (
        <>
          <h1 className="t-display">{s.state === "empty" ? "Every gift has been opened" : "This isn’t one of our gift links"}</h1>
          <a className="btn btn-secondary" href="/">See what Nest does</a>
        </>
      )}
    </section>
  );
}

/** The way to the gift, in three steps; the one to do now carries its button. */
export function GiftSteps({ signedIn, ruleOn, onSignIn, onSetRule }: { signedIn: boolean; ruleOn: boolean; onSignIn: () => void; onSetRule: () => void }) {
  const steps = [
    { label: "Make your Nest wallet", done: signedIn, action: !signedIn && <button className="btn btn-primary btn-s" onClick={onSignIn}>Sign in with a passkey</button> },
    { label: "Set your rule", detail: "Your gift is invested by it", done: ruleOn, action: signedIn && !ruleOn && <button className="btn btn-primary btn-s" onClick={onSetRule}>Set your rule</button> },
    { label: "Open your gift", detail: "Claim it under your address in Add money, publicly or through a private link", done: false,
      action: signedIn && ruleOn && <button className="btn btn-secondary btn-s" onClick={() => document.getElementById("gift-claim")?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" })}>Show me</button> },
  ];
  const now = steps.findIndex((s) => !s.done);
  return (
    <section className="gift-steps" aria-label="Your gift">
      <GiftBox size={56} />
      <ol>
        {steps.map((s, i) => (
          <li key={s.label} data-state={s.done ? "done" : i === now ? "now" : "later"}>
            <span className="gift-step-n" aria-hidden>{s.done ? <Check size={14} weight="bold" /> : i + 1}</span>
            <span><span className="step-label">{s.label}</span>{s.detail && i === now && <span className="t-meta">{s.detail}</span>}</span>
            {i === now && s.action}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Four reels: d.dd. Spinning while the box is drawn, then each lands on its digit, left to right. */
function Reels({ amount }: { amount: number | null }) {
  const digits = amount === null ? null : amount.toFixed(2).replace(".", "").padStart(3, "0").split("").map(Number);
  const reel = (i: number) => (
    <span className="reel" key={i} aria-hidden>
      <span className="reel-strip" data-spin={digits === null || undefined}
        style={digits ? { transform: `translateY(-${(30 + digits[i]) * 2.5}%)`, transitionDuration: `${1100 + i * 450}ms` } : undefined}>
        {Array.from({ length: 40 }, (_, k) => <span key={k}>{k % 10}</span>)}
      </span>
    </span>
  );
  return (
    <div className="reels" role="img" aria-label={amount === null ? "Drawing your gift" : `${amount.toFixed(2)} USDC`}>
      <TokenIcon ticker="USDC" size={36} />
      {reel(0)}<span className="reel-dot">.</span>{reel(1)}{reel(2)}
    </div>
  );
}

type Link = { label: string; box: string };
/** Under the address in Add money: opens the next box into this wallet, or into one of the user's private links. */
export function GiftClaim({ code, account, mode, onClaimed }: { code: string; account: string; mode: "public" | "private"; onClaimed: () => void }) {
  const links: Link[] = mode === "private" ? JSON.parse(localStorage.getItem(`nest.private-links.${account}`) ?? "[]") : [];
  const [box, setBox] = useState(links[0]?.box ?? "");
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState<number | null>(null);
  const [landed, setLanded] = useState(false), [tx, setTx] = useState<string | null>(null), [lid, setLid] = useState(false);
  const [error, setError] = useState("");
  const poll = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => () => clearInterval(poll.current), []);
  const to = mode === "private" ? box : account;
  const claim = async () => {
    setOpen(true); setAmount(null); setError(""); setLanded(false); setLid(false);
    const started = Date.now();
    const res = await fetch("/api/gift", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, account, to, private: mode === "private" }) });
    const body = (await res.json().catch(() => ({}))) as { amount?: number; error?: string };
    if (!res.ok || body.amount === undefined) {
      setError(body.error ?? "Unable to open the gift right now. Try again.");
      if (res.status === 409 && /opened/.test(body.error ?? "")) { localStorage.removeItem(GIFT_KEY); }
      return;
    }
    // Let the reels spin a moment even when the server is quick: the draw should feel like one.
    await new Promise((r) => setTimeout(r, reduced() ? 0 : Math.max(0, 1200 - (Date.now() - started))));
    setAmount(body.amount);
    setTimeout(() => setLid(true), reduced() ? 0 : 2000);
    localStorage.removeItem(GIFT_KEY);
    poll.current = setInterval(async () => {
      const s = await readState(code).catch(() => null);
      if (s?.sent) { clearInterval(poll.current); setLanded(true); setTx(s.tx ?? null); }
    }, 3000);
  };
  const close = (o: boolean) => { if (o) return; setOpen(false); if (amount !== null) { clearInterval(poll.current); onClaimed(); } };
  const ready = mode === "public" || !!box;
  return (
    <div className="gift-claim" id="gift-claim">
      {mode === "private" && links.length > 1 && (
        <label className="field">
          <span className="t-label">Send the gift through</span>
          <select value={box} onChange={(e) => setBox(e.target.value)}>{links.map((l) => <option key={l.box} value={l.box}>{l.label}</option>)}</select>
        </label>
      )}
      <button className="btn btn-primary" onClick={claim} disabled={!ready}>
        <Gift className="icon" size={18} weight="bold" aria-hidden />{mode === "private" ? "Claim your gift privately" : "Claim your gift"}
      </button>
      {!ready && <p className="t-body-sm">Make a private link first, or switch to Public.</p>}
      <Sheet open={open} onOpenChange={close} title="Your gift">
        <div className="gift-reveal" data-landed={amount !== null || undefined}>
          <GiftBox open={lid} size={96} />
          {error ? <Notice tone="warning" title={error} /> : <Reels amount={amount} />}
          <p className="t-body-sm" aria-live="polite">
            {error ? " " : amount === null ? "Drawing your gift…"
              : landed ? (mode === "private" ? "It reached your private link. It comes to your wallet through the pool on that link’s payout schedule, then your rule invests it." : "Landed in your wallet. Your rule invests its share within a minute.")
              : "On its way to your Nest."}
          </p>
          {tx && <a className="link" href={`${BASESCAN}/tx/${tx}`} target="_blank" rel="noopener noreferrer">View on Basescan <ArrowSquareOut className="icon" size={14} aria-hidden /><span className="sr-only">(opens in a new tab)</span></a>}
          {amount !== null && <button className="btn btn-secondary" onClick={() => { close(false); toast("Gift opened"); }}>Done</button>}
        </div>
      </Sheet>
    </div>
  );
}
