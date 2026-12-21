"use client";

import { useEffect, useRef, useState } from "react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Bell, Check, SlidersHorizontal, Wallet } from "@phosphor-icons/react";
import { RULE, SAMPLE, shares, short, usd } from "./data";
import { OnRuleSaved, RuleSheet, type SavedRule } from "./rule-sheet";
import { InstallButton } from "../../pwa";
import { Connect, Logo } from "./shared";
import d from "./d4.module.css";
import s from "./setup.module.css";

// Setting up Nest, one step at a time. The structure is the familiar checklist with a progress row; the spin is ours:
// each finished step flies up and switches on a part of the account itself. The wallet gives the card its colour and
// address, the rule draws the split, the first money counts into the balance, alerts light the bell. By the last step
// the thing you have been building is the account you are about to open.
const SNAP = { type: "spring", stiffness: 420, damping: 32 } as const;
const AIR = 0.6; // seconds a finished step is in the air
const money = { style: "currency", currency: "USD" } as const;
const FIRST = 250; // the sample first deposit

const STEPS = [
  { title: "Connect a wallet", line: "Base Account or the wallet you use", Icon: Wallet, act: "Connect" },
  { title: "Set your rule", line: "What to keep, what to invest", Icon: SlidersHorizontal, act: "Set rule" },
  { title: "Add money", line: "Or share your pay link", Icon: Plus, act: `Add ${usd(FIRST, 0)}` },
  { title: "Turn on alerts", line: "A message each time money lands", Icon: Bell, act: "Turn on" },
] as const;
function Plus({ size }: { size?: number }) { return <Logo t="USDC" size={size ?? 20} />; } // the money step wears USDC's own mark

type Air = { i: number; x: number; y: number; dx: number; dy: number };

/**
 * The real account behind the steps. With it, a step is finished when the account says so (a wallet is connected, a
 * rule is signed, money has arrived, alerts are linked), each button asks the app to do the real thing, and nothing
 * here is simulated. Without it the flow plays on its sample, as in the design gallery.
 */
export type SetupReal = {
  address?: string; wallet?: string;      // the connected wallet and its kind, in words
  rule: SavedRule | null;                 // the signed rule, when auto-invest is on
  balance: number; funded: boolean;       // USDC now, and whether any money has ever arrived
  alerts: boolean | null;                 // linked or not; null where alerts are not offered, and the step is passed over
  busy?: boolean;                         // a wallet window is open: the step's button waits
  notice?: React.ReactNode;               // said under the steps, for example when this browser cannot open a wallet
  onConnect: () => void; onRule: () => void; onAddMoney: () => void; onAlerts: () => void; onSkip: () => void;
};

export function Setup({ theme, onDone, real }: { theme: string; onDone: () => void; real?: SetupReal }) {
  const still = useReducedMotion();
  // How far the real account already is: steps count in order, and a step that is not offered is passed over.
  const flags = real ? [!!real.address, !!real.rule, real.funded, real.alerts !== false] : null;
  const reached = flags ? (flags.findIndex((f) => !f) === -1 ? flags.length : flags.findIndex((f) => !f)) : 0;
  const [done, setDone] = useState(reached); // how many steps are finished (a returning account starts where it is)
  const [air, setAir] = useState<Air | null>(null);
  const [wallet, setWallet] = useState("Base Account");
  const [rule, setRule] = useState<SavedRule>(RULE);
  const [editing, setEditing] = useState(false);
  const wells = useRef<(HTMLElement | null)[]>([]), slots = useRef<(HTMLElement | null)[]>([]);
  const signed = useRef(false); // the rule sheet says goodbye in its own time; the step finishes once it has closed

  /** Finish step i: its icon leaves the row and lands in its slot, and only then does the account gain that part. */
  const finish = (i: number) => {
    if (i !== done || air) return;
    const from = wells.current[i]?.getBoundingClientRect(), to = slots.current[i]?.getBoundingClientRect();
    if (still || !from || !to) { setDone(i + 1); return; }
    setAir({ i, x: from.left, y: from.top, dx: to.left + (to.width - from.width) / 2 - from.left, dy: to.top + (to.height - from.height) / 2 - from.top });
  };
  const land = () => { if (air) { setDone(air.i + 1); setAir(null); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(10); } };
  const on = (i: number) => done > i; // the account has this part
  const shown = real?.rule ?? rule; // the rule drawn on the card: the signed one, or the sample's
  const parts = shares(shown.weights);
  const invest = (FIRST * (100 - shown.keep)) / 100;
  // The real account moved on (a rule was signed, money arrived): the step it finished flies to its slot.
  useEffect(() => { if (real && reached > done && !air) finish(done); else if (real && reached < done) setDone(reached); }, [reached, done, air]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (i: number) => (real ? [real.onConnect, real.onRule, real.onAddMoney, real.onAlerts][i]() : i === 1 ? setEditing(true) : finish(i));

  return (
    <main className={s.setup} id="content" tabIndex={-1}>
      <section className={s.preview} data-on={on(0) || undefined} aria-label="Your account so far">
        <div className={s.top}>
          <div>
            <h1>{done === STEPS.length ? "You are set" : "Set up Nest"}</h1>
            <p><NumberFlow value={done} /> of {STEPS.length} steps done</p>
          </div>
          <ol className={s.slots} aria-hidden>
            {STEPS.map(({ Icon }, i) => (
              <li key={i} ref={(el) => { slots.current[i] = el; }} data-on={on(i) || undefined}>
                <motion.span animate={on(i) ? { scaleX: [1, 1.18, 0.96, 1], scaleY: [1, 0.86, 1.05, 1] } : { scaleX: 1, scaleY: 1 }} transition={{ duration: 0.45, times: [0, 0.3, 0.65, 1] }}>
                  <Icon size={18} />
                </motion.span>
              </li>
            ))}
          </ol>
        </div>
        <p className={s.figure}><NumberFlow value={real ? real.balance : on(2) ? FIRST - (on(1) ? invest : 0) : 0} locales="en-US" format={money} /></p>
        <div className={s.facts}>
          <AnimatePresence initial={false}>
            {on(0) && <motion.p key="w" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={SNAP}><Wallet size={16} aria-hidden />{short(real?.address ?? SAMPLE)} · {real?.wallet ?? wallet}</motion.p>}
            {on(1) && (
              <motion.div key="r" className={s.rule} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={SNAP}>
                <span className={s.bar}><motion.i style={{ flexGrow: shown.keep, originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ ...SNAP, stiffness: 200 }} />{parts.map((p, k) => <motion.b key={p.t} style={{ flexGrow: ((100 - shown.keep) * p.share) / 100, originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ ...SNAP, delay: 0.2 + k * 0.06 }} />)}</span>
                <span className={s.ruleWords}>Keep {shown.keep}% · invest {100 - shown.keep}% in <span className={s.logos}>{parts.map((p) => <Logo key={p.t} t={p.t} size={18} />)}</span></span>
              </motion.div>
            )}
            {!real && on(2) && on(1) && <motion.p key="m" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SNAP, delay: 0.15 }}><Check size={16} weight="bold" aria-hidden />{usd(invest)} of your first {usd(FIRST, 0)} invested</motion.p>}
            {on(3) && <motion.p key="a" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={SNAP}><Bell size={16} weight="fill" aria-hidden />Alerts on</motion.p>}
          </AnimatePresence>
        </div>
      </section>

      <ol className={s.steps}>
        <AnimatePresence initial={false} mode="popLayout">
          {STEPS.map(({ title, line: sample, Icon, act: label }, i) => { const line = real && i === 0 ? "Base Account, with a passkey" : sample; return i >= done && !(real && i === 3 && real.alerts === null) && (
            <motion.li key={title} layout transition={SNAP} data-next={i === done || undefined} exit={{ opacity: 0, scaleY: 0.6, transition: { duration: 0.18 } }} style={{ originY: 0 }}>
              <span className={s.well} ref={(el) => { wells.current[i] = el; }} style={{ visibility: air?.i === i ? "hidden" : undefined }}><Icon size={20} /></span>
              <span className={s.words}><b>{title}</b><small>{line}</small></span>
              {i === 0 && !real ? <Connect theme={theme} className={s.act} disabled={i !== done} onPick={(name) => { setWallet(name); finish(0); }}>{label}</Connect>
                : <motion.button whileTap={{ scale: 0.96 }} className={s.act} disabled={i !== done || !!real?.busy} onClick={() => act(i)}>{real && i === 2 ? "Add money" : label}</motion.button>}
            </motion.li>
          ); })}
        </AnimatePresence>
      </ol>

      {real?.notice}
      {real && done > 0 && done < STEPS.length && <button type="button" className={s.skip} onClick={real.onSkip}>Skip for now</button>}
      <AnimatePresence>
        {done === STEPS.length && (
          <motion.button key="go" className={`${d.pill} ${d.cta} ${s.open}`} whileTap={{ scale: 0.97 }} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SNAP, delay: 0.25 }} onClick={onDone}>
            Open your account<ArrowRight size={18} weight="bold" aria-hidden />
          </motion.button>
        )}
      </AnimatePresence>
      {done === STEPS.length && <InstallButton className={s.install}>Add Nest to your home screen</InstallButton>}

      {/* A finished step in the air: tossed up a little, then down into its slot. */}
      {air && (
        <motion.span className={s.fly} style={{ left: air.x, top: air.y }} initial={{ x: 0, y: 0, scale: 1 }}
          animate={{ x: air.dx, y: [0, Math.min(0, air.dy) - 56, air.dy], scale: [1, 1.2, 0.82] }} onAnimationComplete={land}
          transition={{ duration: AIR, x: { duration: AIR, ease: [0.35, 0, 0.65, 1] }, y: { duration: AIR, times: [0, 0.4, 1], ease: ["easeOut", "easeIn"] }, scale: { duration: AIR, times: [0, 0.4, 1] } }}>
          {(() => { const Icon = STEPS[air.i].Icon; return <Icon size={20} />; })()}
        </motion.span>
      )}

      {!real && (
        <OnRuleSaved value={(r) => { setRule(r); signed.current = true; }}>
          <RuleSheet fresh open={editing} theme={theme} onClose={() => { setEditing(false); if (signed.current) { signed.current = false; setTimeout(() => finish(1), 360); } }} />
        </OnRuleSaved>
      )}
    </main>
  );
}
