"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { INVESTED, KEPT, LOCKUP_BOX, LOCKUP_W, TIGHT, WORD } from "../../mark";
import raw from "./mark.json";
import { RAMPS } from "./palette";

// Nest's mark is Sweep: a block with one curved cut. The piece the cut sets aside is a fifth of the whole by area,
// the share of a payment that is invested by default. Everything that draws the mark reads it from here.
export type Guide = { el: "circle"; cx: number; cy: number; r: number } | { el: "line"; x1: number; y1: number; x2: number; y2: number } | { el: "rect"; x: number; y: number; width: number; height: number };
export type MarkSpec = {
  slug: string; name: string; idea: string; rule: string; viewBox: string;
  kept: string; invested: string; guides: Guide[]; clearspace: number; minSize: number;
  wordmark: { weight: number; tracking: number; capHeight: number; gap: number };
  motion: string; crop?: string;
};
export const MARK = { ...(raw as unknown as Omit<MarkSpec, "kept" | "invested">), kept: KEPT, invested: INVESTED } as MarkSpec;

export { LOCKUP_BOX, LOCKUP_W, TIGHT, WORD }; // the geometry itself lives with the app, in mark.ts

export const INK = RAMPS.neutral[950], BLUE = RAMPS.blue[600], WHITE = "#ffffff";
/** What the mark sits on decides its colours: [the kept part, the invested part, the word]. */
export const TONES = {
  colour: [BLUE, RAMPS.green[500], INK],
  ink: [INK, INK, INK],
  white: [WHITE, WHITE, WHITE],
  onBlue: [WHITE, RAMPS.green[300], WHITE],
  onDark: [WHITE, RAMPS.green[400], WHITE],
} as const;
export type Tone = keyof typeof TONES;

/** `tight` drops the 8-unit margin the drawing carries, so the symbol's own edge is the box (for tiles). */
export function MarkSymbol({ size, tone = "colour", className, tight }: { size?: number | string; tone?: Tone; className?: string; tight?: boolean }) {
  const [kept, invested] = TONES[tone];
  return <svg className={className} width={size} height={size} viewBox={tight ? TIGHT : MARK.viewBox} aria-hidden><path d={MARK.kept} fill={kept} /><path d={MARK.invested} fill={invested} /></svg>;
}

/** The symbol with the word, as one drawing. `height` is the symbol's height. */
export function Lockup({ height = 28, tone = "colour" }: { height?: number; tone?: Tone }) {
  const [kept, invested, word] = TONES[tone];
  return (
    <svg height={height} width={(height * LOCKUP_W) / 84} viewBox={LOCKUP_BOX} role="img" aria-label="Nest" style={{ display: "block" }}>
      <path d={MARK.kept} fill={kept} /><path d={MARK.invested} fill={invested} />{WORD.map((d, i) => <path key={i} d={d} fill={word} />)}
    </svg>
  );
}

// How the mark opens. Short: the payment lands as one block, the cut travels its curve from the top and
// leaves through the side, the piece it sets aside turns green and is carried a little way before settling, and the
// name follows. Long, where the mark has room (the screen an installed app opens on, the landing page, a film): the
// block starts empty, the stocks you can buy drop in like balls and pile up, blue rises through them, then the same
// cut. The block is the mark with its cut closed; BRIDGE is the cut's centre line, a stroke as wide as the cut.
const BLOCK = "M8 8H92V69A23 23 0 0 1 69 92H8Z", BRIDGE = "M36.895 8A32.105 32.105 0 0 0 69 40.105A28.895 28.895 0 0 1 97.895 69";
const SLOW = 1.6; // the long opening runs this much slower than real time, so the pour can be watched
const POUR = 2.05 * SLOW; // seconds until the last stock tops the liquid off and the block is full
export const LONG_END = POUR + 1.08; // seconds until the long opening's last letter has landed (see Opening's word)
/** Each stock's own colour: the liquid is made of them until it turns blue at the end. */
export const HUE: Record<string, string> = { NVDA: "#76b900", MSFT: "#00a4ef", AAPL: "#3a3a3c", GOOGL: "#4285f4", ANT: "#d4a27f", AMZN: "#ff9900", TSLA: "#e31937", META: "#0866ff", SPCX: "#2b2b2e", MSTR: "#f7931a", SNDK: "#e2231a" };
export const BEATS = [
  ["Lands", "0 to 0.2 s", "The payment drops in as one block, gives a little under its own weight and recovers."],
  ["The cut", "0.25 to 0.53 s", "After a beat the rule cuts it in one sweep, from the top and out through the side."],
  ["Set aside", "0.53 to 0.8 s", "The smaller piece turns green as the cut leaves, is carried off a little way and settles."],
  ["Name", "0.71 to 1.01 s", "The four letters rise in, one after another, once the cut is done."],
] as const;
export const BEATS_LONG = [
  ["Pours in", "0.1 to 2 s", "The stocks drop in three bursts. Each splashes into blue that rises as they land, and sinks."],
  ["Full", "2 s", "The last stock tops the blue off."],
  ["The cut", "2.17 to 2.43 s", "The rule cuts it in one sweep, from the top and out through the side."],
  ["Set aside", "2.43 to 2.7 s", "The smaller piece turns green, is carried off a little way, and the mark moves aside."],
  ["Name", "2.72 to 3.05 s", "The four letters rise in, one after another."],
] as const;
const EASE = [0.2, 0.7, 0.2, 1] as const, IN_OUT = [0.6, 0, 0.3, 1] as const;
const STOCKS = ["NVDA", "MSFT", "AAPL", "GOOGL", "ANT", "AMZN", "TSLA", "META", "SPCX", "MSTR", "SNDK"];
const BALLS = 42;

/**
 * The stocks dropping into the block, which fills with blue as they land. A small simulation, the same every time: the
 * balls fall in three uneven bursts under gravity, cannot pass through each other, and are held by the block's sides,
 * floor and round corner. The blue rises with the number landed; a ball that hits it splashes and sinks out of sight,
 * and the last one tops it off. Positions are written straight to the elements each frame, so nothing re-renders.
 */
function Pour({ blue }: { blue: string }) {
  const group = useRef<SVGGElement>(null), liquid = useRef<SVGPathElement>(null), tint = useRef<SVGPathElement>(null), drops = useRef<SVGGElement>(null), edge = useRef<SVGPathElement>(null), plumes = useRef<SVGGElement>(null), base = useRef<SVGRectElement>(null);
  useEffect(() => {
    let seed = 11; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const nodes = [...group.current!.children] as SVGGElement[], dots = [...drops.current!.children] as SVGCircleElement[];
    const born = (i: number) => (i < 8 ? 0.1 + i * 0.035 : i < 30 ? 0.55 + (i - 8) * 0.022 : 1.12 + (i - 30) * 0.03);
    const END = POUR / SLOW, mixed: string[] = [], inks: { x: number; y: number; r: number; at: number; drift: number }[] = []; // simulation seconds until full; the colours poured in so far, oldest first
    const balls = nodes.map((_, i) => { const r = 5.1 + rnd() * 2.3, x = 8 + r + rnd() * (84 - 2 * r), y = -16 - rnd() * 14; return { r, x, y, px: x + (rnd() - 0.5) * 0.9, py: y, turn: 0, born: born(i), wet: false, gone: false, o: 1 }; });
    const flying = dots.map(() => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0 })); let nextDot = 0;
    const ripples: { x: number; t: number; a: number }[] = [];
    const H = 1 / 120, G = 1500;
    let t = 0, acc = 0, last = performance.now(), raf = 0, level = 0.03; // level: share of the block filled, 0 to 1
    const surface = () => 92 - 84 * level;
    const splash = (b: { x: number; r: number }, speed: number) => {
      ripples.push({ x: b.x, t, a: Math.min(1.6, 0.6 + speed * 0.008) });
      const hue = HUE[STOCKS[balls.indexOf(b as (typeof balls)[number]) % STOCKS.length]];
      for (let k = 0; k < 5; k++) { const slot = nextDot++ % flying.length, d = flying[slot]; dots[slot].setAttribute("fill", hue); d.x = b.x + (rnd() - 0.5) * b.r; d.y = surface(); d.vx = (rnd() - 0.5) * 90; d.vy = -(50 + rnd() * 70) * Math.min(1.4, 0.5 + speed / 160); d.life = 0.45 + rnd() * 0.2; }
    };
    const step = () => {
      const landed = balls.filter((b) => b.wet).length / balls.length;
      const target = t >= END - 0.2 ? 1 : Math.min(0.96, landed * 0.98);
      level += (target - level) * Math.min(1, H * (t >= END - 0.2 ? 14 : 5));
      if (t >= END) level = 1;
      const top = surface();
      for (const b of balls) {
        if (t < b.born || b.gone) continue;
        let vx = (b.x - b.px) * 0.985, vy = Math.max(-0.9, (b.y - b.py) * 0.985);
        if (!b.wet && b.y + b.r >= top - 0.6) { b.wet = true; splash(b, vy / H); mixed.push(HUE[STOCKS[balls.indexOf(b) % STOCKS.length]]); inks.push({ x: b.x, y: top + 2, r: b.r * 0.8, at: t, drift: (rnd() - 0.5) * 2 }); } // touches the blue (or the floor, before there is any)
        if (b.wet) { vx *= 0.9; vy *= 0.86; b.o = Math.max(0, b.o - H * 3.2); if (b.o === 0) b.gone = true; } // the blue slows it, and it sinks out of sight
        b.px = b.x; b.py = b.y; b.x += vx; b.y += vy + G * H * H * (b.wet ? 0.35 : 1); b.turn += (vx / b.r) * 57.3;
      }
      for (let pass = 0; pass < 4; pass++) for (let i = 0; i < balls.length; i++) {
        const a = balls[i]; if (t < a.born || a.gone) continue;
        for (let j = i + 1; j < balls.length; j++) {
          const c = balls[j]; if (t < c.born || c.gone) continue;
          const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy) || 0.001, over = a.r + c.r - d;
          if (over > 0) { const ux = ((dx / d) * over) / 2, uy = ((dy / d) * over) / 2; a.x -= ux; a.y -= uy; c.x += ux; c.y += uy; }
        }
        a.x = Math.min(92 - a.r, Math.max(8 + a.r, a.x)); // the sides hold above the rim too, so nothing hangs outside the mark
        if (a.y > 92 - a.r) a.y = 92 - a.r;
        if (a.x > 69 && a.y > 69) { const dx = a.x - 69, dy = a.y - 69, d = Math.hypot(dx, dy), room = 23 - a.r; if (d > room) { a.x = 69 + (dx / d) * room; a.y = 69 + (dy / d) * room; } }
      }
      for (const d of flying) if (d.life > 0) { d.life -= H; d.vy += G * 0.6 * H; d.x += d.vx * H; d.y += d.vy * H; if (d.y > surface() && d.vy > 0) d.life = 0; }
      t += H;
    };
    const frame = (now: number) => {
      if (!liquid.current) return; // taken off the page between two frames
      acc += Math.min(0.05, (now - last) / 1000) / SLOW; last = now;
      while (acc >= H) { step(); acc -= H; }
      balls.forEach((b, i) => { if (t >= b.born) nodes[i].setAttribute("transform", `translate(${b.x.toFixed(2)} ${b.y.toFixed(2)}) rotate(${b.turn.toFixed(1)}) scale(${b.r.toFixed(2)})`); nodes[i].setAttribute("opacity", b.o.toFixed(2)); });
      flying.forEach((d, k) => { dots[k].setAttribute("opacity", d.life > 0 ? Math.min(1, d.life * 4).toFixed(2) : "0"); if (d.life > 0) { dots[k].setAttribute("cx", d.x.toFixed(2)); dots[k].setAttribute("cy", d.y.toFixed(2)); } });
      // the surface: a gentle wave, with a ring of ripple where each ball went in, calming as the block fills
      const top = surface(), calm = level >= 1 ? 0 : 1; let d = `M8 ${top.toFixed(2)}`;
      for (let x = 8; x <= 92; x += 2) {
        let y = top + calm * 0.7 * Math.sin(x * 0.18 - t * 7);
        for (const r of ripples) { const age = t - r.t; if (age < 0.9) { const dist = Math.abs(x - r.x), front = age * 60; y -= calm * r.a * (1 - age / 0.9) * Math.exp(-((dist - front) ** 2) / 60); } }
        d += `L${x} ${y.toFixed(2)}`;
      }
      liquid.current!.setAttribute("d", `${d}L92 96L8 96Z`); tint.current!.setAttribute("d", `${d}L92 96L8 96Z`);
      // the liquid is the stocks themselves: each one that goes in lets out a plume of its colour that sinks, spreads and
      // swirls into the rest (blurred and pushed about by moving noise), until it all turns blue at the end
      edge.current!.setAttribute("d", `${d}L92 96L8 96Z`);
      if (mixed.length) base.current!.setAttribute("fill", mixed[0]);
      const puffs = [...plumes.current!.children] as SVGCircleElement[];
      inks.forEach((k, n) => { const age = t - k.at, c = puffs[n]; if (!c) return;
        c.setAttribute("fill", mixed[n]); c.setAttribute("cx", (k.x + Math.sin(age * 2.2 + k.drift) * 5 + k.drift * age * 3).toFixed(2));
        c.setAttribute("cy", Math.min(96, k.y + age * 16).toFixed(2)); c.setAttribute("r", (k.r + Math.min(1, age / 1.4) * 13).toFixed(2)); c.setAttribute("opacity", "0.9"); });
      tint.current!.setAttribute("opacity", Math.min(1, Math.max(0, (t - (END - 0.75)) / 0.75)).toFixed(3));
      if (t < END + 0.4) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <>
      <defs>
        <clipPath id="nest-liquid"><path ref={edge} d="M8 92H92V96H8Z" /></clipPath>
        <filter id="nest-swirl" x="-30%" y="-30%" width="160%" height="160%">
          <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="4" result="n"><animate attributeName="seed" values="4;5;6;7;8" dur="1.2s" repeatCount="indefinite" /></feTurbulence>
          <feDisplacementMap in="SourceGraphic" in2="n" scale="11" xChannelSelector="R" yChannelSelector="G" />
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>
      <g clipPath="url(#nest-block)"><g clipPath="url(#nest-liquid)">
        <rect ref={base} x="0" y="0" width="100" height="100" fill={blue} />
        <g ref={plumes} filter="url(#nest-swirl)">{Array.from({ length: BALLS }, (_, i) => <circle key={i} r="0" opacity="0" />)}</g>
      </g></g>
      <path ref={liquid} d="M8 92H92V96H8Z" fill="none" />
      <path ref={tint} d="M8 92H92V96H8Z" fill={blue} opacity="0" clipPath="url(#nest-block)" />
      <g ref={group}>
        {Array.from({ length: BALLS }, (_, i) => <g key={i} transform="translate(-200 -200)"><circle r="1" fill="#ffffff" /><image href={`/tokens/${STOCKS[i % STOCKS.length]}.png`} x="-1" y="-1" width="2" height="2" style={{ clipPath: "circle(50%)" }} /></g>)}
      </g>
      <g ref={drops}>{Array.from({ length: 60 }, (_, i) => <circle key={i} r={0.7 + (i % 3) * 0.35} fill={blue} opacity="0" />)}</g>
    </>
  );
}

function Opening({ height, tone, long }: { height: number; tone: Tone; long?: boolean }) {
  const [kept, invested, word] = TONES[tone];
  const cut = long ? POUR + 0.12 : 0.25; // when the cut starts: a beat after the block has landed, or as the last stock tops the blue off
  const centre = (LOCKUP_W - 84) / 2; // the mark fills in the middle, then makes room for the name
  return (
    <svg height={height} width={(height * LOCKUP_W) / 84} viewBox={LOCKUP_BOX} role="img" aria-label="Nest" style={{ display: "block", overflow: "visible" }}>
      <defs><clipPath id="nest-block"><path d={BLOCK} /></clipPath></defs>
      <motion.g initial={{ x: long ? centre : 0 }} animate={{ x: 0 }} transition={{ delay: cut + 0.28, duration: 0.4, ease: IN_OUT }}>
        {long && <>
          <motion.path d={BLOCK} fill={kept} initial={{ opacity: 0.1 }} animate={{ opacity: 0 }} transition={{ delay: POUR, duration: 0 }} />
          <motion.g initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: POUR, duration: 0 }}><Pour blue={kept} /></motion.g>
        </>}
        {/* The block. Short: it drops from just above with its full weight, gives a little and recovers. Long: it is the blue, once full. */}
        <motion.g style={{ transformBox: "fill-box", transformOrigin: "50% 100%" }}
          {...(long ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { delay: POUR, duration: 0 } } : { initial: { y: -10, scaleY: 1 }, animate: { y: [-10, 0, 0], scaleY: [1, 0.97, 1] }, transition: { duration: 0.2, times: [0, 0.7, 1], ease: [[0.42, 0, 1, 1], "easeOut"] } })}>
          <path d={MARK.kept} fill={kept} />
          <motion.path d={MARK.invested} initial={{ fill: kept, x: 0, y: 0 }} animate={{ fill: invested, x: [0, 5, 0], y: [0, -5, 0] }} transition={{ fill: { delay: cut + 0.26, duration: 0 }, x: { delay: cut + 0.28, duration: 0.27, times: [0, 0.41, 1], ease: "easeOut" }, y: { delay: cut + 0.28, duration: 0.27, times: [0, 0.41, 1], ease: "easeOut" } }} />
          <motion.path d={BRIDGE} fill="none" stroke={kept} strokeWidth="12.6" clipPath="url(#nest-block)" initial={{ pathLength: 1, pathOffset: 0 }} animate={{ pathLength: 0, pathOffset: 1 }} transition={{ delay: cut, duration: 0.26, ease: [0.5, 0, 0.2, 1] }} />
        </motion.g>
      </motion.g>
      {WORD.map((d, i) => <motion.path key={i} d={d} fill={word} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: cut + (long ? 0.66 : 0.46) + i * 0.04, duration: 0.18, ease: EASE }} />)}
    </svg>
  );
}

/** In a header the mark is too small for the whole opening and the name should never be away: only the corner lifts off and settles. */
function Accent({ height, tone }: { height: number; tone: Tone }) {
  const [kept, invested, word] = TONES[tone];
  return (
    <svg height={height} width={(height * LOCKUP_W) / 84} viewBox={LOCKUP_BOX} role="img" aria-label="Nest" style={{ display: "block", overflow: "visible" }}>
      <path d={MARK.kept} fill={kept} />
      <motion.path d={MARK.invested} fill={invested} animate={{ x: [0, 14, 0], y: [0, -14, 0] }} transition={{ duration: 0.36, times: [0, 0.36, 1], ease: "easeOut" }} />
      {WORD.map((d, i) => <path key={i} d={d} fill={word} />)}
    </svg>
  );
}

/**
 * The lockup with its opening. The finished lockup is what renders first, so it is there without scripts and with
 * motion turned off; `play` (a number that changes) runs the opening from the start: the long one if `long`, only
 * the corner's lift if `accent`.
 */
export function LockupOpening({ height = 52, tone = "colour", play = 0, long, accent }: { height?: number; tone?: Tone; play?: number; long?: boolean; accent?: boolean }) {
  const still = useReducedMotion(), [run, setRun] = useState(play); // mounted playing: no frame of the finished lockup first
  useEffect(() => { if (play > 0) setRun(play); }, [play]);
  if (run === 0 || still) return <Lockup height={height} tone={tone} />;
  return accent ? <Accent key={run} height={height} tone={tone} /> : <Opening key={`${run}${long ? "l" : "s"}`} height={height} tone={tone} long={long} />;
}

const file = (body: string, box: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${body}</svg>`)}`;
const parts = (tone: Tone) => `<path d="${MARK.kept}" fill="${TONES[tone][0]}"/><path d="${MARK.invested}" fill="${TONES[tone][1]}"/>`;
/** The symbol as a file; on a tile it sits at 64% of the tile, its own edge to edge. */
export function markSvg(tone: Tone, tile?: { fill: string; round?: boolean }) {
  return tile ? file(`<rect width="100" height="100" rx="${tile.round ? 50 : 22}" fill="${tile.fill}"/><g transform="translate(11.9 11.9) scale(0.762)">${parts(tone)}</g>`, "0 0 100 100") : file(parts(tone), TIGHT);
}
/** The lockup as a file, letters outlined, so it needs no font. */
export function lockupSvg(tone: Tone) {
  return file(parts(tone) + WORD.map((d) => `<path d="${d}" fill="${TONES[tone][2]}"/>`).join(""), LOCKUP_BOX);
}
