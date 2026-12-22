"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Tooltip } from "@base-ui/react/tooltip";
import { X } from "@phosphor-icons/react";
import { amountIn } from "@/lib/amount";
import { MARKET, RULE, split } from "./data";
import { LOCKUP_BOX, LOCKUP_W, MARK, WORD } from "./marks";
import s from "./shared.module.css";

// Parts the three directions share. Each direction sets the colours through its own variables (--surface, --ink,
// --line, --action, --seg-track, --seg-on); `theme` is that direction's class, passed to anything drawn outside it.

/** A stock's or partner's logo. The name always sits beside it or in its tooltip, so the image itself is silent. */
export function Logo({ t, size = 20 }: { t: string; size?: number }) {
  if (t === "BASE") return <span className={s.baseSq} style={{ width: size, height: size }} aria-hidden />; // Base's mark is a plain blue square
  // eslint-disable-next-line @next/next/no-img-element -- small static files
  return <img className={s.logo} src={`/tokens/${t}.png`} width={size} height={size} alt="" loading="lazy" decoding="async" />;
}

/** The mark and the word, in the colours of whichever screen it sits on. */
export function Brand({ height = 17 }: { height?: number }) {
  const h = height * 1.25;
  return (
    <svg className={s.brand} height={h} width={(h * LOCKUP_W) / 84} viewBox={LOCKUP_BOX} role="img" aria-label="Nest">
      <path d={MARK.kept} fill="var(--action)" /><path d={MARK.invested} fill="var(--mark, var(--action))" />{WORD.map((d, i) => <path key={i} d={d} fill="var(--ink)" />)}
    </svg>
  );
}

/** A term a newcomer may not know: dotted underline, explained on hover and on keyboard focus. */
export function Hint({ label, children, plain, className, style }: { label: React.ReactNode; children?: React.ReactNode; plain?: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={<span tabIndex={0} className={`${plain ? s.hintPlain : s.hint} ${className ?? ""}`} style={style} />}>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={8} className={s.pos}>
          <Tooltip.Popup className={s.tip}>{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export const Hints = ({ children }: { children: React.ReactNode }) => <Tooltip.Provider delay={120}>{children}</Tooltip.Provider>;

/** A selector: the options share one grey track and the chosen one is the lighter block. Never an accent colour. */
export function Seg<T extends string | number>({ value, onChange, options, label, className, children }: {
  value: T; onChange: (v: T) => void; options: readonly (readonly [T, React.ReactNode])[]; label: string; className?: string; children?: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className={`${s.seg} ${className ?? ""}`}>
      {children}
      {options.map(([id, text]) => (
        <button key={String(id)} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  );
}

/** The rule being edited, and what a payment of `pay` would do under it. Signing is simulated on these pages. */
export function useRule(left: number = RULE.limit, init?: { keep: number; weights: Record<string, number>; limit: number; pay?: number }) {
  const [from] = useState(init ?? RULE); // where this rule started: the sample's, or a real account's
  const [keep, setKeep] = useState(from.keep);
  const [weights, setWeights] = useState<Record<string, number>>(from.weights);
  const [limit, setLimit] = useState(from.limit);
  const [pay, setPay] = useState(init?.pay ?? 1500);
  const toggle = (t: string) => setWeights((w) => {
    if (!w[t]) return { ...w, [t]: 5 };
    if (Object.keys(w).length === 1) return w; // a rule needs at least one stock
    const { [t]: _, ...rest } = w;
    return rest;
  });
  const pick = (mix: Record<string, number>) => { if (Object.keys(mix).length) setWeights(mix); }; // a whole mix at once
  const weigh = (t: string, by: number) => setWeights((w) => ({ ...w, [t]: Math.min(10, Math.max(1, (w[t] ?? 5) + by)) }));
  const room = Math.max(0, left + (limit - from.limit));
  const plan = useMemo(() => split(pay, keep, weights, room), [pay, keep, weights, room]);
  const changed = keep !== RULE.keep || limit !== RULE.limit || JSON.stringify(weights) !== JSON.stringify(RULE.weights);
  const reset = () => { setKeep(RULE.keep); setWeights(RULE.weights); setLimit(RULE.limit); };
  return { keep, setKeep, weights, toggle, weigh, pick, limit, setLimit, pay, setPay, plan, changed, reset, room };
}
export type RuleState = ReturnType<typeof useRule>;

/** An amount of dollars and cents, typed in place. What cannot be read as one, or is over a million, does not go in.
 * `whole` is for a box that takes dollars only: a comma can only mark thousands there, so it is left out. */
export function PayInput({ value, onChange, className, label, whole }: { value: number; onChange: (n: number) => void; className?: string; label: string; whole?: boolean }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => { if (amountIn(text) !== value) setText(value ? String(value) : ""); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const wide = Math.max(3, text.length); // the box is as wide as what is typed; `--n` is that width in written-out characters, for a page that sizes it to its column
  return (
    <label className={`${s.pay} ${className ?? ""}`} style={{ "--n": wide * 1.2 + 1.7 } as React.CSSProperties}>
      <span aria-hidden>$</span>
      <input inputMode="decimal" autoComplete="off" placeholder="0" aria-label={label} value={text} style={{ width: `${wide + 0.5}ch` }}
        onChange={(e) => { const t = e.target.value.replace(whole ? /[^0-9.]/g : /[^0-9.,]/g, "").replace(/(\.\d{2})\d+$/, "$1").slice(0, 12), n = amountIn(t); if (n <= 1_000_000) { setText(t); onChange(n); } }} />
    </label>
  );
}

type Found = { name: string; icon: string; rdns: string };
/** Connect: Base Account first, then the wallets this browser announces (EIP-6963), each with its own logo. */
export function Connect({ className, theme, children, onPick, disabled }: { className?: string; theme: string; children: React.ReactNode; onPick?: (wallet: string) => void; disabled?: boolean }) {
  const [wallets, setWallets] = useState<Found[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const pick = (id: string, name: string) => { if (onPick) { setOpen(false); onPick(name); } else setPicked(id); }; // with onPick the choice is the answer; without, the sample says nothing connects
  useEffect(() => {
    const seen = (e: Event) => {
      const info = (e as CustomEvent<{ info?: Found }>).detail?.info;
      if (info?.name && info.rdns) setWallets((w) => (w.some((x) => x.rdns === info.rdns) ? w : [...w, { name: info.name, icon: info.icon, rdns: info.rdns }]));
    };
    addEventListener("eip6963:announceProvider", seen);
    dispatchEvent(new Event("eip6963:requestProvider"));
    return () => removeEventListener("eip6963:announceProvider", seen);
  }, []);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) setPicked(null); }}>
      <Dialog.Trigger className={className} disabled={disabled}>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className={s.scrim} />
        <Dialog.Popup className={`${theme} ${s.dialog}`}>
          <div className={s.dialogHead}>
            <Dialog.Title className={s.dialogTitle}>Connect a wallet</Dialog.Title>
            <Dialog.Close className={s.close} aria-label="Close"><X size={18} aria-hidden /></Dialog.Close>
          </div>
          <ul className={s.wallets}>
            <li>
              <button type="button" aria-pressed={picked === "base"} onClick={() => pick("base", "Base Account")}>
                <span className={s.baseMark} aria-hidden /><span><b>Base Account</b><small>Passkey. Nothing to install.</small></span>
              </button>
            </li>
            {wallets.map((w) => (
              <li key={w.rdns}>
                <button type="button" aria-pressed={picked === w.rdns} onClick={() => pick(w.rdns, w.name)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- the wallet's own icon, a data URI it announces */}
                  <img src={w.icon} width={28} height={28} alt="" /><span><b>{w.name}</b><small>Owns your Nest account. Pays gas in ETH.</small></span>
                </button>
              </li>
            ))}
          </ul>
          {!wallets.length && <p className={s.dialogNote}>No other wallet found in this browser. MetaMask, Rabby and the like appear here when installed.</p>}
          {picked && <p className={s.dialogNote} role="status">Sample page: nothing connects from here.</p>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const nameOf = (t: string) => MARKET.find((m) => m.t === t)?.name ?? t;
