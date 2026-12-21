"use client";

// A playful aside on the landing's headline: small stock coins rain onto the top of its words in small, irregular groups,
// bounce, knock into each other, roll off either end of the line, drop onto the top edge of the card below, roll off its
// side and fall away. Some fall behind the words instead, straight onto the cards under the headline. Which stock, where it lands, its size, spin and drift are drawn afresh for every coin. One
// requestAnimationFrame loop moves a small pool of nodes by transform and opacity only; it rests while the tab is hidden,
// the headline is off screen or the phone story has moved on, and with reduced motion nothing plays. Render it as the
// last child of the h1 (which must be position: relative; isolation: isolate).
import { memo, useEffect, useRef } from "react";
import { MARKET } from "./data";
import { Logo } from "./shared";
import s from "./falling-coins.module.css";

const POOL = 8, LIFE = 7, PAST = 0.4; // nodes, the longest a coin may live in seconds, and the share of coins that fall behind the words
const G = 2600, BOUNCE = 0.36, KNOCK = 0.4, DRAG = 0.5, AIR = 4; // gravity in px/s², the share of speed kept off a surface and off another coin, rolling friction and air drag per second
const CARDS = ':scope > * > [class*="card"], :scope > [class*="stage"] > [class*="hero"]'; // the cards a coin can land on, from the page's main
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n)), rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
type Ground = { l: number; r: number; y: number; round?: number }; // a card's top edge has rounded ends
type Coin = { el: HTMLElement; x: number; y: number; vx: number; vy: number; r: number; a: number; w: number; dir: number; age: number; floor: number; past: boolean }; // past: it falls behind the words, not onto them
type Scene = { tops: Ground[]; land: Ground; centred: boolean; reach: number; pull: number; fall: number; size: () => number; cap: number };

/** The parts of each line's top that are open to the sky, in the h1's own box: where a coin can land. */
function grounds(h1: HTMLElement): Ground[] {
  const text = [...h1.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
  if (!text) return [];
  const range = document.createRange(); range.selectNodeContents(text);
  const box = h1.getBoundingClientRect(), cs = getComputedStyle(h1), ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return [];
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const m = ctx.measureText("x"), rise = m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent); // a line's rect is taller than its letters
  const lines = [...range.getClientRects()].filter((r) => r.width > 1).sort((a, b) => a.top - b.top);
  const out: Ground[] = [], above: [number, number][] = [];
  for (const r of lines) {
    let open: [number, number][] = [[r.left, r.right]];
    for (const [l, rt] of above) open = open.flatMap(([a, b]) => [[a, Math.min(b, l)], [Math.max(a, rt), b]] as [number, number][]).filter(([a, b]) => b - a > 8);
    for (const [a, b] of open) out.push({ l: a - box.left, r: b - box.left, y: r.top - box.top + r.height * rise - m.actualBoundingBoxAscent });
    above.push([r.left, r.right]);
  }
  return out;
}

/** What a drop needs to know about the headline; read on a resize or a font load, never per frame. */
function scene(h1: HTMLElement): Scene | null {
  const tops = grounds(h1), land = tops[0]; // the top line: a lower one only catches coins where it sticks out
  if (!land) return null;
  const cs = getComputedStyle(h1), font = parseFloat(cs.fontSize), centred = cs.textAlign === "center", width = land.r - land.l, desk = matchMedia("(min-width: 1152px)").matches;
  // Each coin rolls off the left or the right end, at random. Centred (the phone), it lands near the end it leaves by.
  const reach = centred ? Math.min(width / 2, 110) : width;
  return { tops, land, centred, reach, pull: clamp(reach * 1.7, 180, 580), // the line leans toward its end, so no coin stalls on a word
    fall: clamp(font * 3, 90, 200), // how far under the headline a coin fades when no card is there to catch it
    size: desk ? () => font * rand(0.3, 0.4) : () => clamp(clamp(font * 0.34, 18, 24) * rand(0.9, 1.16), 18, 28), cap: width < 340 ? 5 : 7 }; // desktop coins grow with the headline
}

export const FallingCoins = memo(function FallingCoins() {
  const layer = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = layer.current, h1 = el?.parentElement;
    if (!el || !h1 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const free = [...el.children] as HTMLElement[], story = h1.closest<HTMLElement>("[data-beat]"); // the phone story: past its first beat the headline is dimmed under the stage
    let raf = 0, live = true, seen = false, sc: Scene | null = null, last = 0, coins: Coin[] = [];
    let queue: number[] = [], next = 0.7; // seconds until each coin of the group in hand drops, and until the next group is drawn
    let cards: Ground[] = [], edge = [0, 0], stale = true; // the cards' top edges and the screen's sides, in the h1's box; read again after a scroll or a resize
    const look = (s: Scene) => { // reads only, at the start of a frame, before any coin is moved
      const box = h1.getBoundingClientRect();
      edge = [-box.left, document.documentElement.clientWidth - box.left];
      cards = [...(h1.closest("main")?.querySelectorAll<HTMLElement>(CARDS) ?? [])].map((c) => { const r = c.getBoundingClientRect(); return { l: r.left - box.left, r: r.right - box.left, y: r.top - box.top, round: Math.min(parseFloat(getComputedStyle(c).borderTopLeftRadius) || 0, r.width / 2) }; })
        .filter((g) => g.r > g.l && g.y > s.land.y + 20);
      stale = false;
    };
    const drop = (s: Scene) => {
      const node = free.pop();
      if (!node) return;
      const d = s.size(), dir = Math.random() < 0.5 ? -1 : 1, far = rand(d / 2 + 4, s.reach);
      // The cards under the headline are out of reach of a coin that leaves by its ends, so some coins fall behind the words and land on whatever is below.
      const past = cards.length > 0 && Math.random() < PAST, span = past ? [Math.min(s.land.l, ...cards.map((g) => g.l)) + d, Math.max(s.land.r, ...cards.map((g) => g.r)) - d] : null;
      const img = node.firstElementChild as HTMLImageElement;
      img.src = `/tokens/${MARKET[Math.floor(Math.random() * MARKET.length)].t}.png`; img.style.cssText = `width:${d}px;height:${d}px`;
      const under = cards.length ? Math.min(...cards.map((g) => g.y)) + 40 : s.land.y + s.fall; // it stays whole until it is past the first card's top
      coins.push({ el: node, r: d / 2, past, x: span ? rand(span[0], span[1]) : dir > 0 ? s.land.r - far : s.land.l + far, y: s.land.y - d / 2 - rand(150, 220), vx: rand(-40, 70) * dir, vy: 250, a: rand(0, 6), w: rand(-5, 5), dir, age: 0, floor: under });
    };
    /** Pushes the coin out of a fixed point it overlaps and turns its speed back along the line between them. */
    const hit = (c: Coin, px: number, py: number, gap: number) => {
      const dx = c.x - px, dy = c.y - py, d = Math.hypot(dx, dy);
      if (d >= gap || d === 0) return false;
      const ux = dx / d, uy = dy / d, vn = c.vx * ux + c.vy * uy;
      c.x = px + ux * gap; c.y = py + uy * gap;
      if (vn < 0) { const k = vn < -110 ? 1 + BOUNCE : 1; c.vx -= k * vn * ux; c.vy -= k * vn * uy; }
      return true;
    };
    const step = (c: Coin, s: Scene, dt: number) => {
      c.vy += G * dt; c.x += c.vx * dt; c.y += c.vy * dt;
      let pull = 0;
      if (!c.past) for (const g of s.tops) // a line's top, or its corner as the coin tips off the end; only from above
        if (c.y < g.y && hit(c, clamp(c.x, g.l, g.r), g.y, c.r)) pull = c.dir * s.pull;
      for (const g of cards) { // a card's top edge and its two round corners
        const k = g.round ?? 0, flat = c.y < g.y && hit(c, clamp(c.x, g.l + k, g.r - k), g.y, c.r);
        const on = flat || (k > 0 && (hit(c, g.l + k, g.y + k, k + c.r) || hit(c, g.r - k, g.y + k, k + c.r)));
        if (on) { pull = (Math.abs(c.vx) > 30 ? Math.sign(c.vx) : c.x < (g.l + g.r) / 2 ? -1 : 1) * 260; c.floor = g.y + 70; } // it keeps going the way it is rolling, and fades once it has dropped off the side
      }
      if (pull) { c.vx += (pull - c.vx * DRAG) * dt; c.w = c.vx / c.r; } // rolling: the turn follows the distance
      else c.vx -= c.vx * AIR * dt; // in the air it drops rather than flies
      c.a += c.w * dt;
    };
    const bump = () => { // coin against coin: equal weights, pushed apart, a little spring
      for (let i = 0; i < coins.length; i++) for (let j = i + 1; j < coins.length; j++) {
        const a = coins[i], b = coins[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), gap = a.r + b.r;
        if (d >= gap || d === 0) continue;
        const ux = dx / d, uy = dy / d, push = (gap - d) / 2, vn = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
        a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
        if (vn < 0) { const k = ((1 + KNOCK) * vn) / 2; a.vx += k * ux; a.vy += k * uy; b.vx -= k * ux; b.vy -= k * uy; }
      }
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(now - last, 34) / 1000, s = sc; last = now; // clamped: a pause is not made up for
      if (!s) return;
      if (stale) look(s);
      if (!story || story.dataset.beat === "0") { // the rain: groups of one to four, never on a beat
        next -= dt; queue = queue.map((t) => t - dt);
        if (next <= 0 && !queue.length && coins.length + 1 <= s.cap) {
          const n = Math.min(1 + Math.floor(Math.random() * 4), s.cap - coins.length);
          for (let i = 0, t = 0; i < n; i++, t += rand(0.06, 0.25)) queue.push(t);
          next = queue[n - 1] + rand(0.8, 2.2);
        }
        while (queue.length && queue[0] <= 0) { queue.shift(); drop(s); }
      }
      for (let k = 0; k < 2; k++) { for (const c of coins) step(c, s, dt / 2); bump(); } // two half steps a frame
      coins = coins.filter((c) => {
        c.age += dt;
        const fade = Math.min(1 - clamp((c.y - c.floor) / 90, 0, 1), clamp((c.x - c.r - edge[0]) / 20, 0, 1), clamp((edge[1] - c.x - c.r * 1.5) / 20, 0, 1)); // gone before the screen's edge: a coin never widens the page
        if (fade <= 0 || c.age > LIFE) { c.el.style.cssText = ""; free.push(c.el); return false; }
        c.el.style.opacity = String(fade);
        c.el.style.transform = `translate3d(${(c.x - c.r).toFixed(1)}px,${(c.y - c.r).toFixed(1)}px,0) rotate(${c.a.toFixed(3)}rad)`;
        return true;
      });
    };
    const sync = () => { // runs only while the headline is on screen in a tab that shows
      const run = live && seen && !document.hidden && !!sc && !("splash" in document.documentElement.dataset);
      if (run && !raf) { last = performance.now(); stale = true; raf = requestAnimationFrame(frame); }
      if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
    };
    const measure = () => { if (!live) return; sc = scene(h1); stale = true; sync(); };
    const moved = () => { stale = true; };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }), ro = new ResizeObserver(measure);
    document.fonts.ready.then(() => { if (!live) return; measure(); io.observe(h1); ro.observe(h1); addEventListener("resize", measure); });
    if (!story) addEventListener("scroll", moved, { passive: true }); // desktop: the cards on the right stay pinned as the page scrolls. On the phone the card moves with the headline
    document.addEventListener("visibilitychange", sync);
    const splash = "splash" in document.documentElement.dataset ? window.setInterval(() => { sync(); if (raf) clearInterval(splash); }, 400) : 0; // the app's opening, if it plays, goes first
    return () => { live = false; sync(); clearInterval(splash); io.disconnect(); ro.disconnect(); removeEventListener("resize", measure); removeEventListener("scroll", moved); document.removeEventListener("visibilitychange", sync); for (const c of coins) c.el.style.cssText = ""; };
  }, []);
  return <span ref={layer} className={s.layer} aria-hidden>{MARKET.slice(0, POOL).map((m) => <span key={m.t} className={s.coin}><Logo t={m.t} size={24} /></span>)}</span>;
});
