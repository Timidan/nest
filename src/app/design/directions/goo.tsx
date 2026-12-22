"use client";

// The stage's liquid (liquid.ts) for the controls around it, set like jelly and seen from straight above. A control lies
// still until a mouse comes near: then the nearest one swells softly towards it, clings to it for a moment, and jiggles
// back into shape. It stays an ordinary button; without WebGL2 it also looks like one. One <Goo /> inside is all it takes.
import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { frame, useReducedMotion } from "motion/react";
import { Theme } from "./d4";
import { SOLID, flowing, gaveUp } from "./liquid";

const BOXES = 14;
const REACH = 60, MOST = 7, CLING = 10, BORED = 1500; // px from its edge a control notices the mouse, how far it swells by itself, how far it follows; ms without a move before it lets go
const FRAG = `#version 300 es
precision highp float;
uniform vec2 uSize; uniform float uPx, uDark, uSoft; uniform vec4 uPull; uniform int uN;
uniform vec4 uBox[${BOXES}]; uniform vec2 uR[${BOXES}]; uniform vec3 uInk[${BOXES}], uDeep[${BOXES}], uLight[${BOXES}];
out vec4 frag;

float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float near(vec2 o) { return exp(-dot(o, o) / (uSoft * uSoft)); }
float box(vec2 p, int i) {
  vec4 b = uBox[i]; p -= b.xy; vec2 way = vec2(p.x > 0. ? 1. : -1., p.y > 0. ? 1. : -1.);
  float r = min((p.x > 0. ? uR[i].y : uR[i].x) + min(12., length(uPull.zw) * 1.3) * near(b.xy + way * b.zw - uPull.xy), min(b.z, b.w)); // a corner that is pulled gets rounder
  vec2 a = abs(p) - b.zw + r; return min(max(a.x, a.y), 0.) + length(max(a, 0.)) - r;
}
/** Where a bit of jelly lies while nothing pulls at it. */
vec2 rest(vec2 p) { return p - uPull.zw * near(p - uPull.xy - uPull.zw); }
int hit;
float field(vec2 p) { p = rest(p); float f = 1e4; for (int i = 0; i < ${BOXES}; i++) { if (i >= uN) break; float d = box(p, i); if (d < f) { f = d; hit = i; } } return f; }
float bell(float x) { return exp(-x * x); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uPx - gl_FragCoord.y) / uPx;
  float f = field(p); vec2 g = vec2(dFdx(f), -dFdy(f)) * uPx; // measured once, the slope from the pixels beside it: measuring six times took the driver four times as long to compile
  vec4 under = vec4(uDeep[hit] * .7 * (1. - uDark), 1.) * (1. - smoothstep(-5., 5., f - dot(g, vec2(1., 2.6)))) * mix(.26, .42, uDark); // the shadow, tinted by the light it lets through
  f /= max(length(g), .3); // drawn out, its distances are put right again
  float cover = clamp(.5 - f * uPx, 0., 1.); if (cover <= 0.) { frag = under; return; }
  vec4 b = uBox[hit]; vec2 q = rest(p) - b.xy; vec3 c = uInk[hit], light = uLight[hit];
  float u = clamp(b.w / 27., .45, 1.), y = q.y / b.w, side = b.z - abs(q.x), lower = smoothstep(-.3, 1., y);
  c = mix(mix(c, uDeep[hit], (1. - smoothstep(-1., .3, y)) * .45), light, lower * .35); // it lies deeper above, and the light that went in gathers below
  c = mix(c, light * 1.08 + .05, exp(-max(smin(side, b.w - q.y, 18. * u), 0.) / (6. * u)) * lower * .85);
  c = mix(c, vec3(1.), bell((b.w + q.y - 4.6 * u) / (1.5 * u)) * smoothstep(5., 26., side) * (1. - .8 * smoothstep(-.9, .7, q.x / b.z)) * mix(.62, .4, uDark)); // one line of light along the top
  frag = vec4(c * cover, cover) + under * (1. - cover);
}`;

type Rgb = [number, number, number];
/** A colour as the page writes it, as jelly has it: the colour itself, where it lies thick, and where light comes through. */
const known = new Map<string, Rgb[]>(); let probe: CanvasRenderingContext2D | null = null;
function jelly(text: string): Rgb[] {
  if (!known.has(text)) {
    probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true })!; probe.fillStyle = text; probe.fillRect(0, 0, 1, 1);
    const c = [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n / 255) as Rgb, grey = Math.max(...c) - Math.min(...c) < 0.16;
    known.set(text, c[2] > 0.9 && c[0] + c[1] < 0.1 ? [c, [0.02, 0, 0.55], [0.06, 0.36, 1]] : [c, c.map((n) => n * (grey ? 0.94 : 0.72)) as Rgb, c.map((n) => n + (1 - n) * (grey ? 0.12 : 0.28)) as Rgb]);
  }
  return known.get(text)!;
}

/** One WebGL2 canvas, off the page, paints every control; each keeps its own copy of the picture. */
function createPainter() {
  const canvas = document.createElement("canvas"), gl = gaveUp() ? null : canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  const prog = gl.createProgram()!, aside = gl.getExtension("KHR_parallel_shader_compile"), places = new Map<string, WebGLUniformLocation | null>();
  for (const [type, code] of [[gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }"], [gl.FRAGMENT_SHADER, FRAG]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(prog, s); }
  gl.linkProgram(prog); gl.bindVertexArray(gl.createVertexArray());
  let state: "making" | "ready" | "failed" = "making"; const stop = () => { state = "failed"; wake(); };
  canvas.addEventListener("webglcontextlost", stop); addEventListener(SOLID, stop); // SOLID: the stage found this device too slow
  const u = (n: string) => { if (!places.has(n)) places.set(n, gl.getUniformLocation(prog, n)); return places.get(n)!; };
  return {
    state() {
      if (state !== "making" || (aside && !gl.getProgramParameter(prog, aside.COMPLETION_STATUS_KHR))) return state;
      if (gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.useProgram(prog); return (state = "ready"); }
      console.error("goo:", gl.getProgramInfoLog(prog)); return (state = "failed");
    },
    paint(to: CanvasRenderingContext2D, px: number, dark: boolean, soft: number, pull: number[], boxes: number[][], radii: number[][], inks: Rgb[][]) {
      const { width: w, height: h } = to.canvas;
      if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(u("uSize"), w / px, h / px); gl.uniform1f(u("uPx"), px); gl.uniform1f(u("uDark"), dark ? 1 : 0); gl.uniform1f(u("uSoft"), soft); gl.uniform4fv(u("uPull"), pull);
      gl.uniform1i(u("uN"), boxes.length); gl.uniform4fv(u("uBox"), boxes.flat()); gl.uniform2fv(u("uR"), radii.flat());
      ["uInk", "uDeep", "uLight"].forEach((name, i) => gl.uniform3fv(u(name), inks.flatMap((ink) => ink[i])));
      gl.drawArrays(gl.TRIANGLES, 0, 3); to.clearRect(0, 0, w, h); to.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
    },
  };
}
let painter: ReturnType<typeof createPainter> | undefined;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
type Spring = { x: number; v: number };
const at = (x: number): Spring => ({ x, v: 0 });
/** One step of a spring that swings `hz` times a second: the lower `ease`, the longer it jiggles. Says if it still moves. */
function swing(s: Spring, to: number, hz: number, ease: number, dt: number) {
  const w = hz * 6.283; s.v += ((to - s.x) * w * w - 2 * ease * w * s.v) * dt; s.x += s.v * dt;
  return Math.abs(s.v) > 0.5 || Math.abs(to - s.x) > 0.03;
}

type Opts = { ink: string; parts?: string; flow?: boolean; still: boolean; dark: boolean };
type Control = ReturnType<typeof createControl>;
const all = new Set<Control>();
const mouse = { x: 0, y: 0, wasX: 0, wasY: 0, vx: 0, vy: 0, moved: 0, over: null as Element | null, down: null as Element | null, here: false };
let awake = false, last = 0, held: Control | null = null;
const wake = () => { if (awake) return; last = performance.now(); Object.assign(mouse, { wasX: mouse.x, wasY: mouse.y, vx: 0, vy: 0 }); next(); };
const next = () => { awake = true; frame.postRender(tick); }; // after the page's own animations, so jelly that follows one is never a frame behind

function tick({ timestamp: now }: { timestamp: number }) {
  awake = false;
  const dt = clamp((now - last) / 1000, 0.001, 0.04), quick = Math.min(1, dt * 18); last = now;
  if (painter?.state() === "failed") { for (const c of all) c.plain(); return; }
  if (painter?.state() !== "ready") return wake();
  mouse.vx += ((mouse.x - mouse.wasX) / dt - mouse.vx) * quick; mouse.vy += ((mouse.y - mouse.wasY) / dt - mouse.vy) * quick; mouse.wasX = mouse.x; mouse.wasY = mouse.y;
  // the nearest control has the mouse, unless that is on something else that can be pressed, or has been left lying
  held = null; let least = REACH, busy = false;
  for (const c of all) { const d = c.far(); if (d < least && (!d || now - mouse.moved < BORED)) { held = c; least = d; } }
  for (const c of all) busy = c.frame(dt, c === held) || busy;
  if (busy || (held && now - mouse.moved < BORED)) next();
}
const PRESSED = "a, button, input, select, textarea, label, summary";
function onPointer(e: PointerEvent) {
  const touch = e.pointerType !== "mouse"; if (touch && e.type === "pointermove") return;
  const on = e.target instanceof Element ? e.target : null, over = on?.matches("[data-goo] > canvas") ? document.elementsFromPoint(e.clientX, e.clientY)[1] : on; // a swell can lie over the control next to it: that one counts
  Object.assign(mouse, { x: e.clientX, y: e.clientY, moved: performance.now(), over, here: !touch, down: e.type === "pointerdown" ? on : e.type === "pointermove" && e.buttons ? mouse.down : null });
  wake();
}
const onLeave = () => { mouse.here = false; mouse.down = null; wake(); };
const KINDS = ["pointermove", "pointerdown", "pointerup", "pointercancel"] as const;

function createControl(canvas: HTMLCanvasElement, host: HTMLElement, first: Opts) {
  const ctx = canvas.getContext("2d")!; let opts = first, w = 0, h = 0, dirty = true, clings = false, calm = 0, shown = "";
  let root: Element = host; while (root.parentElement && root.parentElement !== document.body) root = root.parentElement; // a sheet over the page is another branch of it: nothing under it reaches
  const spot = { x: at(0), y: at(0) }, tug = { x: at(0), y: at(0) }; // where the mouse has hold of it, and how far it is drawn out there
  let els: HTMLElement[] = [], inks: Rgb[][] = [], radii: number[][] = [], sides: Spring[][] = [], fat: Spring[] = [], was: number[] = [];
  /** Reads the parts' colours and corners from the page's styles. */
  const read = () => {
    const base = getComputedStyle(canvas).getPropertyValue(opts.ink).trim();
    els = opts.parts ? [...host.querySelectorAll<HTMLElement>(opts.parts)].slice(0, BOXES) : [host];
    const styles = els.map((el) => getComputedStyle(el));
    inks = styles.map((c) => jelly(c.getPropertyValue("--goo").trim() || base)); radii = styles.map((c) => [parseFloat(c.borderTopLeftRadius) || 0, parseFloat(c.borderTopRightRadius) || 0]);
  };
  read();

  return {
    set(o: Opts) { opts = o; read(); dirty = true; },
    size(a: number, b: number) { w = a; h = b; dirty = true; },
    /** How far the mouse is from its edge; Infinity when that is none of its business. */
    far() {
      if (opts.parts || opts.still || !w || !mouse.here || !root.contains(mouse.over) || (mouse.down && !host.contains(mouse.down))) return Infinity;
      const on = mouse.over!.closest(PRESSED); if (on && !host.contains(on)) return Infinity;
      const b = host.getBoundingClientRect(), d = Math.hypot(mouse.x - clamp(mouse.x, b.left, b.right), mouse.y - clamp(mouse.y, b.top, b.bottom));
      return d >= REACH || (host.checkVisibility?.({ visibilityProperty: true }) ?? true) ? d : Infinity;
    },
    /** Back to the plain button. */
    plain() { delete host.dataset.goo; for (const k of ["background", "boxShadow", "translate", "isolation"] as const) host.style[k] = ""; canvas.style.display = "none"; },

    frame(dt: number, mine: boolean) {
      const b = host.getBoundingClientRect(); if (!w || b.bottom < -300 || b.top > innerHeight + 300) return false;
      const x = mouse.x - b.left, y = mouse.y - b.top, nx = clamp(x, 0, w), ny = clamp(y, 0, h), d = Math.hypot(x - nx, y - ny), long = Math.hypot(tug.x.x, tug.y.x);
      if (!mine || d > CLING + 4) clings = false; else if (d < long + 3) clings = true;
      const out = !mine || !d ? 0 : clings ? Math.min(d, CLING) : MOST * (1 - d / REACH) ** 1.4, stir = mine && !d, round = 1 - 0.6 * Math.abs(((x - nx) * (y - ny)) / (d * d || 1)); // on it, a moving mouse drags it along a little; a corner gives less
      const toX = out ? ((x - nx) / d) * out * round : stir ? clamp(mouse.vx * 0.006, -4, 4) : 0, toY = out ? ((y - ny) / d) * out * round : stir ? clamp(mouse.vy * 0.006, -4, 4) : 0;
      if (mine && long < 0.3) { spot.x = at(nx); spot.y = at(ny); }
      const goal = els.map((el) => { if (el === host) return [0, 0, w, h]; const r = el.getBoundingClientRect(); return [r.left - b.left, r.top - b.top, r.right - b.left, r.bottom - b.top]; });
      const flows = opts.flow && !opts.still, press = !opts.parts && !opts.still && !!mouse.down && host.contains(mouse.down);
      if (!flows || sides.length !== goal.length) sides = goal.map((r) => r.map(at));
      if (fat.length !== goal.length) { fat = goal.map(() => at(0)); was = []; }
      const wide = sides.map((e) => e[2].x - e[0].x), thick = wide.map((n, i) => (opts.still ? 0 : press ? -1 : clamp((((was[i] ?? n) - n) / dt / Math.max(8, n)) * 0.4, -1, 1))); was = wide; // what gets narrower gets thicker, and jiggles after
      const steps = Math.ceil(dt * 240); let moving = false;
      for (let i = 0; i < steps; i++) {
        moving = false; const go = (a: Spring, to: number, hz: number, ease: number) => { moving = swing(a, to, hz, ease, dt / steps) || moving; };
        if (mine) { go(spot.x, nx, 8, 1); go(spot.y, ny, 8, 1); }
        go(tug.x, toX, clings ? 5 : 4.2, clings ? 0.6 : 0.24); go(tug.y, toY, clings ? 5 : 4.2, clings ? 0.6 : 0.24);
        thick.forEach((to, k) => go(fat[k], to, 4.4, press ? 0.6 : 0.2));
        if (flows) goal.forEach((r, k) => r.forEach((to, side) => { // the side in front runs ahead of the one behind, so it stretches on the way
          const e = sides[k], ahead = side === 0 ? to < e[0].x : side === 2 ? to > e[2].x : true; go(e[side], to, ahead ? 5 : 3.4, 0.72); e[side].x = clamp(e[side].x, 2, (side % 2 ? h : w) - 2);
        }));
      }
      const key = goal.flat().map(Math.round).join(), busy = moving || key !== shown; shown = key; calm = busy ? 0 : calm + dt;
      if (busy || dirty) this.draw(b);
      dirty = false;
      return calm < 0.3;
    },

    draw(b: DOMRect) {
      const px = Math.min(devicePixelRatio || 1, 2), room = opts.parts ? 10 : CLING + 12, right = clamp(document.documentElement.clientWidth - b.right - 1, 0, room); // never past the page's side: that would let it scroll sideways
      const W = Math.ceil(w + room + right), H = Math.ceil(h + room * 2), cw = Math.round(W * px), ch = Math.round(H * px);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; Object.assign(canvas.style, { left: `${-room}px`, top: `${-room}px`, width: `${W}px`, height: `${H}px` }); }
      const boxes = sides.map((e, i) => { const [x0, y0, x1, y1] = e.map((q) => q.x), f = fat[i].x * (opts.parts ? 1.5 : 2); return [(x0 + x1) / 2 + room, (y0 + y1) / 2 + room, Math.max(1, (x1 - x0) / 2 - (opts.parts ? 0 : f)), (y1 - y0) / 2 + f]; });
      const long = Math.hypot(tug.x.x, tug.y.x);
      painter!.paint(ctx, px, opts.dark, clamp(h * 0.68, 20, 37) * (1 - long / 70), [spot.x.x + room, spot.y.x + room, tug.x.x, tug.y.x], boxes, radii.map((r, i) => r.map((q) => Math.min(q, boxes[i][2], boxes[i][3]))), inks);
      if (!opts.parts) { host.style.translate = long > 0.05 ? `${tug.x.x * 0.2}px ${tug.y.x * 0.2}px` : ""; canvas.style.pointerEvents = clings ? "auto" : "none"; } // while it holds the mouse, what holds it is part of the button
      if (host.dataset.goo === undefined) { host.dataset.goo = ""; if (!opts.parts) Object.assign(host.style, { background: "none", boxShadow: "none" }); }
    },
  };
}

/** Makes the control it sits in jelly. `ink` is the theme's name for its colour; `parts` picks the pieces inside it that are
 * jelly instead of the whole; `flow` lets those run to a new place. */
export function Goo({ ink = "--action", parts, flow }: { ink?: string; parts?: string; flow?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), it = useRef<Control | null>(null), still = !!useReducedMotion();
  useContext(Theme); // light and dark have their own colours
  const opts = (): Opts => ({ ink, parts, flow, still, dark: getComputedStyle(ref.current!).colorScheme.includes("dark") });
  useEffect(() => {
    let gone = false, end = () => {};
    flowing.then(() => {
      if (gone || matchMedia("(forced-colors: active)").matches || !(painter ??= createPainter())) return;
      const host = ref.current!.parentElement!, c = createControl(ref.current!, host, opts()); it.current = c;
      ref.current!.style.display = ""; host.style.isolation = "isolate"; if (getComputedStyle(host).position === "static") host.style.position = "relative";
      if (!all.size) { for (const k of KINDS) addEventListener(k, onPointer, { passive: true }); document.documentElement.addEventListener("pointerleave", onLeave); addEventListener("scroll", wake, { passive: true }); }
      all.add(c);
      const o = new ResizeObserver(([e]) => { c.size(e.borderBoxSize[0].inlineSize, e.borderBoxSize[0].blockSize); wake(); }); o.observe(host);
      end = () => {
        o.disconnect(); all.delete(c); c.plain(); it.current = null;
        if (!all.size) { for (const k of KINDS) removeEventListener(k, onPointer); document.documentElement.removeEventListener("pointerleave", onLeave); removeEventListener("scroll", wake); }
      };
    });
    return () => { gone = true; end(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (it.current) { it.current.set(opts()); wake(); } }); // whatever changed around it: its colours, its words, which part is chosen
  // no size until it is drawn: left to itself a canvas is 300px wide, and would widen a phone's page
  return <canvas ref={ref} aria-hidden style={{ position: "absolute", zIndex: -1, width: 0, height: 0, pointerEvents: "none", maxWidth: "none" }} />;
}
