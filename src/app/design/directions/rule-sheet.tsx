"use client";

import { createContext, useContext, useEffect, useEffectEvent, useState, type Ref } from "react";
import { Drawer } from "@base-ui/react/drawer";
import NumberFlow from "@number-flow/react";
import {
  ArrowDown, ArrowUp, CaretDown, Check, DotsSixVertical,
  LinkSimple, Minus, Plus, PlusCircle, Trash, X,
} from "@phosphor-icons/react";
import {
  AnimatePresence, motion, Reorder, useDragControls, useIsPresent, useReducedMotion,
} from "motion/react";
import { MARKET, RULE, shares, usd } from "./data";
import { Hint, Logo, PayInput, Seg, nameOf, useRule, type RuleState } from "./shared";
import { IndexCarousel } from "./index-carousel";
import d from "./d4.module.css";
import s from "./rule-sheet.module.css";

export type SavedRule = Pick<RuleState, "keep" | "weights" | "limit">;
/** The sheet on a real account: where it starts, what signing does, and what a real rule needs beyond the sample's. */
export type RuleReal = {
  saved: (SavedRule & { settled?: boolean }) | null; // the rule that is on
  start?: Partial<SavedRule> | null; // a mix carried in from the landing page or a shared link
  presets: readonly number[]; // the weekly limits offered, in whole dollars
  spent: number; // dollars invested in the last 7 days
  wait: string; // how long a buy takes once Base has settled the payment, in words
  unavailable?: string; // why signing cannot work yet
  sign: (rule: SavedRule & { settled: boolean }) => Promise<void>; // the wallet signs; throws when it is refused
  turnOff: () => Promise<void>;
  copyMix?: (weights: Record<string, number>) => void;
  extra?: (rule: SavedRule) => React.ReactNode; // more to do with the draft as it stands, such as trying it on Base
};
export const OnRuleSaved = createContext<((rule: SavedRule) => void) | null>(null);

const limits = [[250, "$250"], [500, "$500"], [1000, "$1,000"]] as const;
const spring = { type: "spring", stiffness: 420, damping: 32 } as const;
const dollars = { style: "currency", currency: "USD", maximumFractionDigits: 0 } as const;
const roll = { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" };

type Phase = "edit" | "saved" | "next" | "collapse";

function StockRow({ ref, t, share, rule, index, count, moving, move, remove }: {
  ref?: Ref<HTMLLIElement>;
  t: string;
  share: number;
  rule: RuleState;
  index: number;
  count: number;
  moving: boolean;
  move: (by: number) => void;
  remove: () => void;
}) {
  const drag = useDragControls();
  const present = useIsPresent();
  const still = useReducedMotion();
  const [lifted, setLifted] = useState(false);

  const name = nameOf(t), weight = rule.weights[t];
  const Less = moving ? ArrowUp : Minus;
  const More = moving ? ArrowDown : Plus;

  return (
    <Reorder.Item
      ref={ref}
      value={t}
      layout="position"
      className={s.row}
      inert={!present}
      dragListener={false}
      dragControls={drag}
      dragMomentum={false}
      dragElastic={!still}
      onDragStart={() => setLifted(true)}
      onDragEnd={() => setLifted(false)}
      data-lifted={lifted || undefined}
      initial={still ? false : { scale: 0.92 }}
      animate={{ scale: lifted && !still ? 1.018 : 1 }}
      exit={still ? undefined : {
        opacity: 0,
        scaleY: 0.1,
        transition: { duration: 0.16 },
      }}
      transition={still ? { duration: 0 } : spring}
    >
      <span
        className={s.grip}
        aria-hidden
        data-single={count === 1 || undefined}
        onPointerDown={e => { if (count > 1) drag.start(e); }}
      >
        {count > 1 && <DotsSixVertical size={16} weight="bold" />}
        <Logo t={t} size={30} />
      </span>

      <span className={s.company}>
        <b>{name}</b>
        <NumberFlow
          value={share}
          format={{ maximumFractionDigits: 1 }}
          suffix="%"
          locales="en-US"
          animated={!still}
          transformTiming={roll}
        />
      </span>

      <div
        className={s.stepper}
        role="group"
        aria-label={moving ? `Position of ${name}` : `Weight of ${name}`}
      >
        <button
          type="button"
          disabled={moving ? index === 0 : weight === 1}
          aria-label={moving ? `Move ${name} up` : `Decrease ${name} weight`}
          onClick={() => moving ? move(-1) : rule.weigh(t, -1)}
        >
          <Less size={18} weight="bold" aria-hidden />
        </button>

        <b aria-live="polite">{moving ? index + 1 : weight}</b>

        <button
          type="button"
          disabled={moving ? index === count - 1 : weight === 10}
          aria-label={moving ? `Move ${name} down` : `Increase ${name} weight`}
          onClick={() => moving ? move(1) : rule.weigh(t, 1)}
        >
          <More size={18} weight="bold" aria-hidden />
        </button>
      </div>

      <button
        type="button"
        className={s.remove}
        disabled={count === 1}
        aria-label={`Remove ${name}`}
        onClick={remove}
      >
        <Trash size={19} aria-hidden />
      </button>
    </Reorder.Item>
  );
}

/** The first message moves up to make room for the second.
 * Both fold back into the same position before the sheet closes.
 */
function Confirmation({ phase, still }: { phase: Phase; still: boolean }) {
  const stacked = phase === "next";
  const closing = phase === "collapse";

  return (
    <div className={s.toasts} role="status" aria-atomic="true">
      {phase !== "edit" && (
        <motion.div
          className={s.stack}
          initial={still ? false : { y: 12, scale: 0.96 }}
          animate={{
            y: closing ? 10 : 0,
            scale: closing ? 0.94 : 1,
            opacity: closing ? 0 : 1,
          }}
          transition={closing ? { duration: 0.2 } : spring}
        >
          <motion.b
            initial={false}
            animate={{ y: stacked ? -52 : 0, scale: stacked ? 0.96 : 1 }}
            transition={still ? { duration: 0 } : closing ? { duration: 0.16 } : spring}
          >
            Rule saved
          </motion.b>

          {(stacked || closing) && (
            <motion.span
              initial={still ? false : { y: 14, scale: 0.95 }}
              animate={{ y: 0, scale: 1 }}
              transition={spring}
            >
              Your next payment follows it
            </motion.span>
          )}
        </motion.div>
      )}
    </div>
  );
}

export function RuleSheet({ open, onClose, theme, fresh: asked, real }: {
  open: boolean;
  onClose: () => void;
  theme: string;
  /** A first rule: it can be signed as it stands, without changing anything. */
  fresh?: boolean;
  real?: RuleReal;
}) {
  // A real account starts from a carried mix, then its saved rule, then two stocks at the smallest limit.
  const [first] = useState(() => real && {
    keep: real.start?.keep ?? real.saved?.keep ?? 80,
    weights: real.start?.weights ?? real.saved?.weights ?? { NVDA: 5, ANT: 5 },
    limit: real.start?.limit ?? real.saved?.limit ?? real.presets[0],
    pay: 100,
  });
  const rule = useRule(first ? first.limit - (real?.spent ?? 0) : undefined, first || undefined);
  const { keep, setKeep, weights, limit, setLimit, pay, plan } = rule;
  const fresh = real ? !real.saved : asked;

  // useRule owns the weights. Ordering is independent of their values.
  const [order, setOrder] = useState(() => Object.keys(weights));
  const [saved, setSaved] = useState<SavedRule & { settled?: boolean }>(() => real?.saved ?? first ?? RULE);
  const publish = useContext(OnRuleSaved);
  const [settled, setSettled] = useState(!!real?.saved?.settled);
  const [other, setOther] = useState(!!first && !real!.presets.includes(first.limit)); // a typed weekly limit
  const [notUs, setNotUs] = useState(false);
  const [busy, setBusy] = useState(false);

  const [moving, setMoving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [phase, setPhase] = useState<Phase>("edit");

  const still = !!useReducedMotion();
  const signed = phase !== "edit";

  const ordered = Object.fromEntries(order.map(t => [t, weights[t]]));
  const changed = keep !== saved.keep || limit !== saved.limit ||
    JSON.stringify(ordered) !== JSON.stringify(saved.weights) || (!!real && settled !== !!saved.settled);
  const blocked = !!real && (busy || limit < 1 || !!real.unavailable || (!real.saved && !notUs));

  const unpicked = MARKET.filter(({ t }) => !weights[t]);

  /** Bring the draft to a rule: missing picks first, extras after, so the last-stock guard holds throughout. */
  function show(to: SavedRule & { settled?: boolean }) {
    setKeep(to.keep);
    setLimit(to.limit);
    setOrder(Object.keys(to.weights));
    setSettled(!!to.settled);
    if (real) setOther(!real.presets.includes(to.limit));

    for (const [t, w] of Object.entries(to.weights)) {
      if (!weights[t]) rule.toggle(t);
      rule.weigh(t, w - (weights[t] ?? 5));
    }

    for (const t of order) {
      if (!to.weights[t]) rule.toggle(t);
    }
  }

  // The account reloads on a timer: only a real change to the saved rule moves the draft, never a reload mid-edit.
  const savedKey = JSON.stringify(real?.saved ?? null);
  const follow = useEffectEvent(() => {
    if (real?.saved && savedKey !== JSON.stringify(saved)) { setSaved(real.saved); show(real.saved); }
  });
  useEffect(follow, [savedKey]);

  async function sign() {
    if ((!changed && !fresh) || signed || blocked) return;

    const next = { keep, limit, weights: ordered, settled };
    if (real) {
      setBusy(true);
      try { await real.sign(next); } catch { return; } finally { setBusy(false); } // refused or failed: the sheet stays as it was
    }
    setSaved(next);
    publish?.(next);
    setPhase(still ? "next" : "saved");
  }

  // Each phase owns one timer. A re-render of the payment replay
  // cannot restart the confirmation or leave an old timer running.
  const finish = useEffectEvent(onClose);

  useEffect(() => {
    if (!open || phase === "edit") return;

    const timer = window.setTimeout(() => {
      if (phase === "saved") setPhase("next");
      else if (phase === "next" && !still) setPhase("collapse");
      else finish();
    }, phase === "saved" ? 560 : phase === "next" ? 1900 : 230);

    return () => window.clearTimeout(timer);
  }, [open, phase, still]);

  function afterClose() {
    setAdding(false);
    setMoving(false);
    setPhase("edit");

    if (!changed || (real && !real.saved)) return; // a first rule keeps its draft until it is signed

    show(saved);
  }

  return (
    <Drawer.Root
      open={open}
      onOpenChange={next => { if (!next) onClose(); }}
      onOpenChangeComplete={next => { if (!next) afterClose(); }}
    >
      <Drawer.Portal>
        <Drawer.Backdrop className={`${d.scrim} ${s.scrim}`} />

        <Drawer.Viewport className={d.sheetView}>
          <Drawer.Popup className={`${theme} ${d.sheet} ${s.sheet}`}>
            <header className={s.head}>
              <div className={d.grab} aria-hidden />
              <Drawer.Title className={d.sheetTitle}>Auto-invest</Drawer.Title>

              <Drawer.Close className={s.close} aria-label="Close Auto-invest">
                <X size={20} aria-hidden />
              </Drawer.Close>
            </header>

            <motion.div
              layoutScroll
              data-base-ui-swipe-ignore=""
              className={s.body}
              inert={signed}
            >
              <div className={s.figures}>
                <button
                  type="button"
                  disabled={keep === 95}
                  onClick={() => setKeep(keep + 5)}
                  aria-label={`Keep ${keep}%. Increase by 5 percentage points`}
                >
                  Keep
                  <NumberFlow
                    value={keep}
                    suffix="%"
                    animated={!still}
                    transformTiming={roll}
                  />
                  <PlusCircle size={20} aria-hidden />
                </button>

                <button
                  type="button"
                  disabled={keep === 20}
                  onClick={() => setKeep(keep - 5)}
                  aria-label={`Invest ${100 - keep}%. Increase by 5 percentage points`}
                >
                  Invest
                  <NumberFlow
                    value={100 - keep}
                    suffix="%"
                    animated={!still}
                    transformTiming={roll}
                  />
                  <PlusCircle size={20} aria-hidden />
                </button>
              </div>

              <div className={s.range}>
                <div className={s.rail} aria-hidden>
                  <i style={{ transform: `scaleX(${keep / 100})` }} />
                </div>

                <input
                  type="range"
                  min={20}
                  max={95}
                  step={5}
                  value={keep}
                  onChange={e => setKeep(e.currentTarget.valueAsNumber)}
                  aria-label="Percentage to keep"
                  aria-valuetext={`Keep ${keep}%, invest ${100 - keep}%`}
                />
              </div>

              <IndexCarousel
                onPick={members => {
                  // Add the new members before removing old ones, so the last-stock guard in useRule is never hit.
                  for (const t of members) {
                    if (!weights[t]) rule.toggle(t);
                    else rule.weigh(t, 5 - weights[t]);
                  }
                  for (const t of order) {
                    if (!members.includes(t)) rule.toggle(t);
                  }
                  setOrder([...members]);
                  setAdding(false);
                  setMoving(false);
                }}
              />

              <div className={s.heading}>
                <h3>Your stocks</h3>

                {moving ? <span>Position</span> : (
                  <Hint
                    className={s.hint}
                    label="A stock with weight 6 gets twice as much as one with weight 3."
                  >
                    Weight
                  </Hint>
                )}

                <button
                  type="button"
                  disabled={order.length === 1}
                  aria-pressed={moving}
                  onClick={() => {
                    setAdding(false);
                    setMoving(!moving);
                  }}
                >
                  {moving ? "Done" : "Reorder"}
                </button>
              </div>

              <Reorder.Group
                axis="y"
                values={order}
                onReorder={setOrder}
                className={s.list}
                aria-label="Your stocks"
              >
                <AnimatePresence initial={false} mode="popLayout">
                  {shares(ordered).map(({ t, share }, index) => (
                    <StockRow
                      key={t}
                      t={t}
                      share={share}
                      rule={rule}
                      index={index}
                      count={order.length}
                      moving={moving}
                      move={by => {
                        const next = [...order];
                        [next[index], next[index + by]] = [
                          next[index + by],
                          next[index],
                        ];
                        setOrder(next);
                      }}
                      remove={() => {
                        if (order.length === 1) return;
                        rule.toggle(t);
                        setOrder(order.filter(id => id !== t));
                        if (order.length === 2) setMoving(false);
                      }}
                    />
                  ))}
                </AnimatePresence>
              </Reorder.Group>

              <motion.div
                layout="position"
                transition={still ? { duration: 0 } : spring}
              >
                <button
                  type="button"
                  className={s.add}
                  disabled={!unpicked.length}
                  aria-expanded={adding}
                  onClick={() => {
                    setMoving(false);
                    setAdding(!adding);
                  }}
                >
                  <Plus size={19} weight="bold" aria-hidden />
                  {unpicked.length ? "Add a stock" : "All stocks added"}

                  <motion.span
                    initial={false}
                    animate={{ rotate: adding ? 180 : 0 }}
                    transition={still ? { duration: 0 } : spring}
                  >
                    <CaretDown size={16} aria-hidden />
                  </motion.span>
                </button>

                {adding && (
                  <div className={s.choices}>
                    {unpicked.map(({ t, name }, i) => (
                      <button
                        type="button"
                        key={t}
                        aria-label={`Add ${name}`}
                        onClick={() => {
                          rule.toggle(t);
                          setOrder([...order, t]);
                          setAdding(false);
                        }}
                      >
                        <motion.span
                          initial={still ? false : {
                            x: `-${(i % 4) * 88}%`,
                            y: 0,
                            scale: 0.78,
                          }}
                          animate={{
                            x: "0%",
                            y: still ? 0 : [0, -8, 0],
                            scale: 1,
                          }}
                          transition={still ? { duration: 0 } : {
                            ...spring,
                            delay: (i % 4) * 0.025,
                            y: {
                              type: "tween",
                              duration: 0.28,
                              ease: ["easeOut", "easeInOut"],
                            },
                          }}
                        >
                          <Logo t={t} size={32} />
                        </motion.span>

                        {name}
                      </button>
                    ))}
                  </div>
                )}
              </motion.div>

              <motion.div
                className={s.week}
                layout="position"
                transition={still ? { duration: 0 } : spring}
              >
                <h3>
                  <Hint
                    className={s.hint}
                    label="Once you reach this amount, you keep the rest of that week’s payments."
                  >
                    Most per week
                  </Hint>
                </h3>

                {real ? (
                  <>
                    <Seg<number>
                      className={s.limits}
                      label="Most per week"
                      value={other ? 0 : limit}
                      onChange={v => { setOther(!v); if (v) setLimit(v); }}
                      options={[...real.presets.map(v => [v, `$${v.toLocaleString("en-US")}`] as const), [0, "Other"] as const]}
                    />
                    {other && (
                      <PayInput
                        className={s.other}
                        label="Most per week, in whole dollars"
                        value={limit}
                        onChange={n => setLimit(Math.round(n))}
                      />
                    )}
                  </>
                ) : (
                  <Seg<number>
                    className={s.limits}
                    label="Most per week"
                    value={limit}
                    onChange={setLimit}
                    options={limits}
                  />
                )}
              </motion.div>

              {real && (
                <motion.div className={s.real} layout="position" transition={still ? { duration: 0 } : spring}>
                  {real.copyMix && order.length > 1 && (
                    <button type="button" className={s.quiet} onClick={() => real.copyMix!(ordered)}>
                      <LinkSimple size={17} aria-hidden />Copy a link to this mix
                    </button>
                  )}
                  <label className={s.check}>
                    <input type="checkbox" checked={settled} onChange={e => setSettled(e.currentTarget.checked)} />
                    <span>Wait for Base to settle each payment<small>Buys {real.wait} after it lands, not about one</small></span>
                  </label>
                  {real.extra?.({ keep, limit, weights: ordered })}
                  {real.saved && (
                    <p className={s.onNow}>
                      <span><b>On</b> · up to ${real.saved.limit.toLocaleString("en-US")} a week</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try { await real.turnOff(); onClose(); } catch { /* said by the caller */ } finally { setBusy(false); }
                        }}
                      >
                        Turn off
                      </button>
                    </p>
                  )}
                </motion.div>
              )}
            </motion.div>

            <footer className={s.footer} data-base-ui-swipe-ignore="">
              <Confirmation phase={phase} still={still} />

              <p aria-live="polite" aria-atomic="true">
                <small>
                  {real?.spent ? `With $${real.spent.toLocaleString("en-US", { maximumFractionDigits: 2 })} already invested this week` : "At the start of a week"}
                  {plan.capped && " · Weekly limit applied"}
                </small>

                A {usd(pay, 0)} payment keeps{" "}
                <b>
                  <NumberFlow
                    value={plan.kept}
                    locales="en-US"
                    format={dollars}
                    animated={!still}
                    transformTiming={roll}
                  />
                </b>{" "}
                and invests{" "}
                <b>
                  <NumberFlow
                    value={plan.invest}
                    locales="en-US"
                    format={dollars}
                    animated={!still}
                    transformTiming={roll}
                  />
                </b>.
              </p>

              {real && !real.saved && (
                <label className={s.check}>
                  <input type="checkbox" checked={notUs} onChange={e => setNotUs(e.currentTarget.checked)} />
                  <span>I am not a US person and I am not in the US.</span>
                </label>
              )}
              {real?.unavailable && <p className={s.cannot}>{real.unavailable}</p>}

              <motion.button
                type="button"
                className={s.save}
                disabled={(!changed && !fresh) || signed || blocked}
                onClick={sign}
                whileTap={still ? undefined : { scale: 0.975 }}
                transition={spring}
              >
                {signed ? (
                  <>
                    {/* A moving window reveals the Phosphor check.
                        The inner translation keeps the ink stationary. */}
                    <motion.span
                      className={s.window}
                      initial={still ? false : { x: "-100%" }}
                      animate={{ x: "0%" }}
                      transition={{ duration: 0.3, ease: "easeOut" }}
                    >
                      <motion.span
                        initial={still ? false : { x: "100%" }}
                        animate={{ x: "0%" }}
                        transition={{ duration: 0.3, ease: "easeOut" }}
                      >
                        <Check size={24} weight="bold" aria-hidden />
                      </motion.span>
                    </motion.span>
                    Signed
                  </>
                ) : busy ? "Waiting for your wallet" : real && !real.saved ? `Allow up to $${limit.toLocaleString("en-US")} a week` : "Save and sign"}
              </motion.button>
            </footer>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
