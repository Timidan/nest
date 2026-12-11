"use client";

// Sealed nests (gift boxes in the code and database), in the app: the card every new wallet sees, the Claim button
// under the address, and the claim modal: the rule, Telegram (one gift per Telegram account, and what the bot can and
// cannot do), where the gift goes, then the egg cracking open. The amount is drawn on the server (src/lib/gift.ts); the reels only show it.
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, ArrowSquareOut, Check, CircleNotch, DownloadSimple, Egg, EggCrack, ShieldCheck, XLogo } from "@phosphor-icons/react";
import { Notice, Sheet, TokenIcon } from "./ui";
import { BASE_D, RIM_D } from "./mark-animation";
import { BASESCAN } from "@/lib/chain";

export type GiftStatus = { open: boolean; left: number; total: number; claimed: boolean; recent: { n: number; who: string | null; at: number }[] };
export const giftStatus = async (account?: string): Promise<GiftStatus> => (await fetch(`/api/gift${account ? `?account=${account}` : ""}`)).json();
const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const OPENED = "nest.gift-opened"; // one gift per browser too
// After opening a nest: a quote of the announcement on X, and the poster (/api/poster) to attach or pass on.
const ANNOUNCEMENT = "2130664119514603706";
// A quote of the announcement: X shows a post's link at the end of the text as the quoted post.
const QUOTED = `https://x.com/Timidan_x/status/${ANNOUNCEMENT}`;
/** The post: what this person claimed and how much of it their rule put into which stocks. */
function shareText(amount: number, invest: number, picks: string[]) {
  // Tickers, at most three named, so the post stays well under 280 characters with the quoted link.
  const shown = picks.slice(0, 3), more = picks.length - shown.length;
  const list = more > 0 ? `${shown.join(", ")} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0];
  return `cracked a sealed nest on base mainnet: ${amount.toFixed(2)} usdc, and my rule put ${((amount * invest) / 100).toFixed(2)} of it straight into ${list} stock tokens.\n\nsealed nests still left. make a nest wallet, set a rule, crack yours: nest.timidan.xyz\n\n@buildonbase`;
}
const intent = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(QUOTED)}`;

// The pod's strands: ellipses through its middle at different turns, like reeds wound into a ball. Olive ones are the
// payments the logo winds into its bowl; the rest are ink. [turn in degrees, half-height, olive?]
const STRANDS: [number, number, boolean][] = [[0, 9, false], [28, 13, true], [58, 7, false], [90, 11, false], [118, 14, true], [148, 8, false], [74, 18, false], [-16, 16, true]];

/**
 * A sealed nest: a pod of wound reeds resting in Nest's bowl (the logo's two strokes), closed with a wax seal stamped
 * with the bowl. Cracking it: the seal splits and falls, the reeds unwind one by one (the logo's winding, run
 * backwards), and a USDC coin rises out of the bowl. Blurred while still locked. The end state holds without motion.
 */
export function GiftBox({ open = false, locked = false, size = 120 }: { open?: boolean; locked?: boolean; size?: number }) {
  const id = "n" + useId().replace(/[^a-z0-9]/gi, "");
  return (
    <svg className="gift-box" data-open={open || undefined} data-locked={locked || undefined} width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <defs>
        <clipPath id={`${id}p`}><circle cx="50" cy="38" r="27" /></clipPath>
        <clipPath id={`${id}l`}><rect x="0" y="0" width="50" height="100" /></clipPath>
        <clipPath id={`${id}r`}><rect x="50" y="0" width="50" height="100" /></clipPath>
        <clipPath id={`${id}c`}><circle cx="50" cy="29" r="14" /></clipPath>
      </defs>
      <path className="nest-bowl" d={BASE_D} />
      <g className="nest-coin">
        <circle cx="50" cy="29" r="15.5" className="coin-rim" />
        <image href="/tokens/USDC.png" x="36" y="15" width="28" height="28" clipPath={`url(#${id}c)`} />
      </g>
      <g className="pod">
        <circle className="pod-body" cx="50" cy="38" r="27" />
        <g clipPath={`url(#${id}p)`}>
          {STRANDS.map(([turn, ry, olive], i) => (
            <ellipse key={i} className={`pod-strand${olive ? " olive" : ""}`} style={{ "--i": i } as React.CSSProperties} cx="50" cy="38" rx="30" ry={ry} transform={`rotate(${turn} 50 38)`} pathLength={1} />
          ))}
        </g>
        <circle className="pod-strand pod-edge" style={{ "--i": STRANDS.length } as React.CSSProperties} cx="50" cy="38" r="27" pathLength={1} />
      </g>
      <path className="nest-bowl" d={RIM_D} />
      {[["l", -1], ["r", 1]].map(([side, dir]) => (
        <g key={side} className="pod-seal" style={{ "--dir": dir } as React.CSSProperties} clipPath={`url(#${id}${side})`}>
          <circle cx="50" cy="31" r="9" className="seal-wax" />
          <path d={BASE_D} className="seal-mark" transform="translate(43.2 24) scale(0.136)" />
          <path d={RIM_D} className="seal-mark" transform="translate(43.2 24) scale(0.136)" />
        </g>
      ))}
    </svg>
  );
}

const ago = (at: number) => { const s = Math.max(1, Math.round((Date.now() - at) / 1000)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`; };

/**
 * The landing page's gift event, while it runs: every nest drawn (cracked ones faded), how many are left, the latest
 * openings as they happen, and the way in. Polls every ten seconds; a new opening slides in at the top.
 */
function useGift() {
  const [s, setS] = useState<GiftStatus | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    let live = true;
    const pull = () => giftStatus().then((x) => live && setS(x)).catch(() => {});
    pull();
    const t = setInterval(pull, 10_000), c = setInterval(() => tick((n) => n + 1), 5_000);
    return () => { live = false; clearInterval(t); clearInterval(c); };
  }, []);
  return s;
}

/** The top of the landing page while gifts run: one line, its height kept from the first paint so nothing below jumps. */
export function GiftStrip() {
  const s = useGift();
  if (s && (!s.total || !s.left)) return null;
  return (
    <a className="gift-strip" href="/app" aria-label={s ? `${s.left} of ${s.total} sealed nests of USDC left on Base mainnet. Claim yours` : "Sealed nests of USDC on Base mainnet"}>
      <Egg className="icon" size={18} weight="fill" aria-hidden />
      <span>{s ? <><b className="t-data">{s.left} of {s.total}</b> sealed nests of USDC left on Base mainnet</> : "Sealed nests of USDC on Base mainnet"}</span>
      <span className="gift-strip-go">Claim yours <ArrowRight className="icon" size={16} weight="bold" aria-hidden /></span>
    </a>
  );
}

export function GiftEvent() {
  const s = useGift();
  if (!s || !s.total) return null;
  const opened = s.total - s.left;
  return (
    <section className="section" id="gifts" aria-label="Sealed nests"><div className="gift-event">
      <div className="ge-main">
        <GiftBox open={opened > 0} size={104} />
        <div className="ge-copy">
          <h2 className="ge-title">{s.left ? <>{s.total} sealed nests of USDC on <span className="ge-base"><TokenIcon ticker="BASE" size={22} />Base mainnet</span></> : "Every sealed nest has been cracked"}</h2>
          <p className="t-body-sm">{s.left ? "Make a Nest wallet, set your rule, crack a nest. Your rule turns the USDC inside into stock tokens." : "Thanks to everyone who stress-tested Nest."}</p>
          {s.left > 0 && <a className="btn btn-primary" href="/app"><Egg className="icon" size={18} weight="bold" aria-hidden />Claim a sealed nest</a>}
        </div>
        <div className="ge-count" aria-live="polite">
          <span className="ge-left">{s.left}</span>
          <span className="t-meta">of {s.total} left</span>
        </div>
      </div>
      <div className="ge-boxes" aria-hidden>{Array.from({ length: s.total }, (_, i) => <span key={i} data-open={i < opened || undefined} />)}</div>
      {s.recent.length > 0 && (
        <ol className="ge-feed" aria-label="Latest openings">
          {s.recent.map((r) => (
            <li key={r.n}>
              <Egg className="icon" size={16} weight="fill" aria-hidden />
              <span className="ge-who">{r.who ?? "A private link"}</span>
              <span>cracked a nest</span>
              <time className="t-meta">{ago(r.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </div></section>
  );
}

/** On the home screen of a wallet that has not opened its gift yet. */
export function GiftCard({ left, ruleOn, onOpen }: { left: number; ruleOn: boolean; onOpen: () => void }) {
  return (
    <section className="gift-card" aria-label="Your sealed nest">
      <GiftBox locked={!ruleOn} size={72} />
      <div>
        <h2 className="t-title">A sealed nest is waiting for you</h2>
        <p className="t-body-sm">A random amount of USDC, invested by your rule. {left} left.</p>
      </div>
      <button className="btn btn-primary btn-s" onClick={onOpen}><Egg className="icon" size={16} weight="bold" aria-hidden />Claim your sealed nest</button>
    </section>
  );
}

/** Four reels: d.dd. Spinning while the nest is drawn, then each lands on its digit, left to right. */
function Reels({ amount }: { amount: number | null }) {
  const digits = amount === null ? null : amount.toFixed(2).replace(".", "").padStart(3, "0").split("").map(Number);
  const whole = digits ? digits.length - 2 : 1; // reels before the point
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
      {Array.from({ length: whole }, (_, i) => reel(i))}<span className="reel-dot">.</span>{reel(whole)}{reel(whole + 1)}
    </div>
  );
}

type Link = { label: string; box: string };
type Props = {
  invest: number; picks: string[]; // the rule's invest share (%) and stocks, for the post and the poster
  open: boolean; onClose: () => void; account: string; ruleOn: boolean;
  telegram: { linked: boolean } | null; // null while Nest's bot is not running
  privateOn: boolean; // private links work right now
  onSetRule: () => void; onConnectTelegram: () => Promise<string>; onRefresh: () => Promise<void>; onClaimed: () => void;
};

/** The claim, step by step, then the egg cracking open in the same window. */
export function GiftModal({ open, onClose, account, invest, picks, ruleOn, telegram, privateOn, onSetRule, onConnectTelegram, onRefresh, onClaimed }: Props) {
  const links: Link[] = open && privateOn ? JSON.parse(localStorage.getItem(`nest.private-links.${account}`) ?? "[]") : [];
  const [via, setVia] = useState<"wallet" | string>("wallet"); // the wallet, or a private link's box
  const [tgUrl, setTgUrl] = useState<string | null>(null), [tgBusy, setTgBusy] = useState(false);
  const [phase, setPhase] = useState<"steps" | "drawing" | "open">("steps");
  const [amount, setAmount] = useState<number | null>(null), [lid, setLid] = useState(false), [boxN, setBoxN] = useState(0);
  const [landed, setLanded] = useState(false), [tx, setTx] = useState<string | null>(null);
  const [error, setError] = useState("");
  const poll = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => () => clearInterval(poll.current), []);
  // While the user is pressing Start in Telegram, look for the link every few seconds.
  useEffect(() => {
    if (!open || !tgUrl || telegram?.linked) return;
    const t = setInterval(() => { onRefresh(); }, 4000);
    return () => clearInterval(t);
  }, [open, tgUrl, telegram?.linked, onRefresh]);
  const linked = !!telegram?.linked, ready = ruleOn && linked;
  const browserUsed = typeof localStorage !== "undefined" && !!localStorage.getItem(OPENED);

  const connect = async () => {
    setTgBusy(true); setError("");
    try { setTgUrl(await onConnectTelegram()); } catch (e) { setError((e as Error).message || "Unable to reach Telegram. Try again."); } finally { setTgBusy(false); }
  };
  const claim = async () => {
    setPhase("drawing"); setAmount(null); setError(""); setLid(false);
    const started = Date.now(), privately = via !== "wallet";
    const res = await fetch("/api/gift", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, to: privately ? via : account, private: privately }) });
    const body = (await res.json().catch(() => ({}))) as { amount?: number; n?: number; error?: string };
    if (!res.ok || body.amount === undefined) { setError(body.error ?? "Unable to open the gift right now. Try again."); setPhase("steps"); return; }
    await new Promise((r) => setTimeout(r, reduced() ? 0 : Math.max(0, 1200 - (Date.now() - started)))); // the draw should feel like one
    localStorage.setItem(OPENED, "1");
    setAmount(body.amount); setBoxN(body.n ?? 0); setPhase("open");
    setTimeout(() => setLid(true), reduced() ? 0 : 2000);
    poll.current = setInterval(async () => {
      const s = (await (await fetch(`/api/gift?n=${body.n}`)).json().catch(() => null)) as { sent: boolean; tx: string | null } | null;
      if (s?.sent) { clearInterval(poll.current); setLanded(true); setTx(s.tx); }
    }, 3000);
  };
  const posterUrl = `/api/poster?account=${account}${boxN ? `&n=${boxN}` : ""}`;
  // Phones: the share sheet carries the poster itself into the X app, with the text and the quoted announcement.
  // Elsewhere (or if the sheet is refused) the link opens X's composer with the text; the poster is saved separately.
  const share = async (e: React.MouseEvent, amt: number) => {
    if (typeof navigator.canShare !== "function") return;
    e.preventDefault();
    const text = `${shareText(amt, invest, picks)}\n\n${QUOTED}`;
    try {
      const file = new File([await (await fetch(posterUrl)).blob()], "nest-sealed-nest.png", { type: "image/png" });
      if (!navigator.canShare({ files: [file] })) throw new Error();
      await navigator.share({ files: [file], text });
    } catch (err) {
      if ((err as Error).name !== "AbortError") window.open(intent(shareText(amt, invest, picks)), "_blank", "noopener");
    }
  };
  const close = (o: boolean) => { if (o) return; clearInterval(poll.current); onClose(); if (phase === "open") { onClaimed(); setPhase("steps"); } };

  const step = (done: boolean, now: boolean, n: number, label: string, body?: React.ReactNode) => (
    <li data-state={done ? "done" : now ? "now" : "later"}>
      <span className="gift-step-n" aria-hidden>{done ? <Check size={14} weight="bold" /> : n}</span>
      <div><span className="step-label">{label}</span>{body}</div>
    </li>
  );
  return (
    <Sheet open={open} onOpenChange={close} title="Your sealed nest">
      {phase === "steps" ? (
        <div className="gift-modal">
          <GiftBox locked={!ready} size={88} />
          <ol className="gift-steps">
            {step(true, false, 1, "Your Nest wallet")}
            {step(ruleOn, !ruleOn, 2, "Set your rule", !ruleOn && <>
              <p className="t-meta">Your gift is invested by it, like any payment.</p>
              <button className="btn btn-primary btn-s" onClick={() => { onClose(); onSetRule(); }}>Set your rule</button>
            </>)}
            {step(linked, ruleOn && !linked, 3, "Connect Telegram", !linked && <>
              <div className="gift-why">
                <ShieldCheck className="icon" size={18} aria-hidden />
                <p className="t-meta">It keeps gifts to one per person. Nest&rsquo;s bot only sends you messages: when money lands and what it bought. It can&rsquo;t move money, sign anything or see your keys. Disconnect it any time.</p>
              </div>
              {!telegram ? <p className="t-body-sm">Telegram is down for a moment. Try again soon.</p>
                : tgUrl ? <><a className="btn btn-primary btn-s" href={tgUrl} target="_blank" rel="noopener noreferrer">Open Telegram</a><p className="t-meta gift-wait"><CircleNotch className="icon spin" size={14} aria-hidden />Waiting for you to press Start in Telegram…</p></>
                : <button className="btn btn-secondary btn-s" disabled={!ruleOn || tgBusy} data-loading={tgBusy} onClick={connect}>Connect Telegram</button>}
            </>)}
            {step(false, ready, 4, "Crack your nest", ready && links.length > 0 && (
              <div className="track" role="group" aria-label="Where the gift goes">
                <button aria-pressed={via === "wallet"} onClick={() => setVia("wallet")}>To my wallet</button>
                {links.map((l) => <button key={l.box} aria-pressed={via === l.box} onClick={() => setVia(l.box)}>Private: {l.label}</button>)}
              </div>
            ))}
          </ol>
          {error && <Notice tone="warning" title={error} />}
          {browserUsed && <p className="t-body-sm">A gift was already opened in this browser.</p>}
          <button className="btn btn-primary" disabled={!ready || browserUsed} onClick={claim}><EggCrack className="icon" size={18} weight="bold" aria-hidden />Crack your sealed nest</button>
          <p className="t-meta">One gift per person. Not available in the US.</p>
        </div>
      ) : (
        <div className="gift-reveal" data-landed={amount !== null || undefined}>
          <GiftBox open={lid} size={96} />
          <Reels amount={amount} />
          <p className="t-body-sm" aria-live="polite">
            {amount === null ? "Drawing your gift…"
              : landed ? (via !== "wallet" ? "It reached your private link. It comes to your wallet through the pool on that link’s payout schedule, then your rule invests it." : "Landed in your wallet. Your rule invests its share within a minute, and Telegram tells you.")
              : "On its way to your Nest."}
          </p>
          {tx && <a className="link" href={`${BASESCAN}/tx/${tx}`} target="_blank" rel="noopener noreferrer">View on Basescan <ArrowSquareOut className="icon" size={14} aria-hidden /><span className="sr-only">(opens in a new tab)</span></a>}
          {amount !== null && <>
            <div className="gift-share">
              <a className="btn btn-primary" href={intent(shareText(amount, invest, picks))} target="_blank" rel="noopener noreferrer" onClick={(e) => share(e, amount)}><XLogo className="icon" size={18} weight="bold" aria-hidden />Post on X</a>
              <a className="btn btn-secondary" href={posterUrl} download="nest-sealed-nest.png"><DownloadSimple className="icon" size={18} weight="bold" aria-hidden />Save poster</a>
            </div>
            <p className="t-meta">Help someone else crack one: post it, or send them the poster.</p>
            <button className="btn btn-quiet" onClick={() => close(false)}>Done</button>
          </>}
        </div>
      )}
    </Sheet>
  );
}
