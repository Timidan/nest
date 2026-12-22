"use client";

// The keep / invest control: the Latest payment bar, made to drag. The seam between kept and invested is the handle; the
// invested part is split by stock, each in its logo's colour at any setting; a piece too narrow for its logo shows only its
// colour. A native range input sits on top, so keyboard, screen readers and touch work as on any slider.
import { useLayoutEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { motion, useReducedMotion, type MotionStyle } from "motion/react";
import { shares } from "./data";
import { Goo } from "./goo";
import { HUE } from "./marks";
import { Logo } from "./shared";
import s from "./split-bar.module.css";

const MIN = 20, MAX = 95, SPRING = { type: "spring", stiffness: 520, damping: 34 } as const;

type Props = { keep: number; setKeep: (n: number) => void; weights: Record<string, number>; label: string; jelly?: boolean; input?: InputHTMLAttributes<HTMLInputElement> };

export function SplitBar({ keep, setKeep, weights, label, jelly, input }: Props) {
  const still = !!useReducedMotion(), t = still ? { duration: 0 } : SPRING;
  const [held, setHeld] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); return () => ro.disconnect();
  }, []);
  const legs = shares(weights).map((l) => ({ t: l.t, share: l.share / 100 }));
  // Narrow pieces close their gaps to 1px, so a small invested part is colour rather than white space.
  const gap = ((w - 3 * legs.length) * (100 - keep)) / 100 / legs.length < 12 ? 1 : 3;
  // The seam sits in the gap after the kept part; the gaps take their width out of the shares.
  const G = gap * legs.length, seam = (k: number) => ((w - G) * k) / 100 + gap / 2;
  const hold = (on: boolean) => setHeld(on);
  return (
    <div className={s.bar} ref={box}>
      {jelly && <Goo parts={`.${s.track} > i`} />}
      <div className={s.track} aria-hidden>
        <motion.i className={s.kept} initial={false} animate={{ flexGrow: keep }} transition={t}><Logo t="USDC" size={18} /></motion.i>
        {legs.map((l) => {
          const room = ((w - G) * (100 - keep) * l.share) / 100 >= 28; // 28px: room for a logo
          return (
            <motion.i key={l.t} className={s.leg} style={{ "--goo": HUE[l.t] } as MotionStyle} initial={false} animate={{ flexGrow: (100 - keep) * l.share, marginLeft: gap }} transition={t}>
              <motion.span initial={false} animate={{ opacity: room ? 1 : 0, scale: room ? 1 : 0.6 }} transition={t}><Logo t={l.t} size={18} /></motion.span>
            </motion.i>
          );
        })}
      </div>
      {w > 0 && <>
        <motion.span className={s.seam} aria-hidden initial={false} animate={{ x: seam(keep), scaleY: held ? 1.12 : 1, scaleX: held ? 1.3 : 1 }} transition={t} />
        <input {...input} type="range" className={s.input} min={MIN} max={MAX} step={5} value={keep}
          style={{ left: seam(MIN) - 24, width: seam(MAX) - seam(MIN) + 48 }}
          onChange={(e) => setKeep(e.currentTarget.valueAsNumber)} aria-label={label} aria-valuetext={`Keep ${keep}%, invest ${100 - keep}%`}
          onPointerDown={(e) => { hold(true); input?.onPointerDown?.(e); }} onPointerUp={(e) => { hold(false); input?.onPointerUp?.(e); }}
          onPointerCancel={(e) => { hold(false); input?.onPointerCancel?.(e); }} onBlur={(e) => { hold(false); input?.onBlur?.(e); }} />
      </>}
    </div>
  );
}
