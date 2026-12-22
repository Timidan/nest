// A payment as a solid: Nest's mark (mark.ts) with its cut closed, lying on the page's floor. The cut is the mark's own
// curve, slid along the diagonal until the corner it sets aside is the share being invested; at a fifth it is the mark
// exactly. Areas are money: a stock's piece covers its part of the payment, in the corner and as the tile it becomes.
// Drawn on a 2D canvas with a parallel projection, so logos and figures lie flat on the faces and stay sharp at any size.
import { createLiquid, type Drop, type Liquid, type Pour } from "./liquid";
import { HUE } from "./marks";
export { HUE as HUES };

export type Pt = [number, number]; // across, down the block's top face, in the mark's units (the block is 84 wide)
export const S = 84;
const R = 23, RIGHT = Math.PI / 2;
export const DEEP = 15; // how thick every solid is
const quarter = (n: number, f: (a: number) => Pt) => Array.from({ length: n + 1 }, (_, i) => f((i / n) * RIGHT));
export const BLOCK: Pt[] = [[0, 0], [S, 0], ...quarter(14, (a) => [S - R + R * Math.cos(a), S - R + R * Math.sin(a)]), [0, S]]; // clockwise, as every outline here
export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (k: number) => { const x = clamp(k); return x * x * (3 - 2 * x); };
const area = (p: Pt[]) => p.reduce((sum, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return sum + x * v - u * y; }, 0) / 2;
const WHOLE = area(BLOCK);
export const middle = (p: Pt[]): Pt => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
const centroid = (p: Pt[]): Pt => {
  let x = 0, y = 0, a = 0;
  p.forEach(([x0, y0], i) => { const [x1, y1] = p[(i + 1) % p.length], c = x0 * y1 - x1 * y0; a += c; x += (x0 + x1) * c; y += (y0 + y1) * c; });
  return Math.abs(a) < 1e-6 ? middle(p) : [x / (3 * a), y / (3 * a)];
};

// Distances along the block's edge, clockwise from its top left corner.
const reach = BLOCK.map(((sum) => ([x, y]: Pt, i: number) => { const [u, v] = BLOCK[Math.max(0, i - 1)]; return (sum += Math.hypot(x - u, y - v)); })(0));
const LAP = reach[reach.length - 1] + S;
const onEdge = (s: number): Pt => {
  const d = ((s % LAP) + LAP) % LAP, i = reach.findLastIndex((r) => r <= d), a = BLOCK[i], b = BLOCK[(i + 1) % BLOCK.length], k = (d - reach[i]) / ((reach[i + 1] ?? LAP) - reach[i]);
  return [mix(a[0], b[0], k), mix(a[1], b[1], k)];
};
const edgeAt = ([x, y]: Pt) => {
  let best = 0, near = Infinity;
  BLOCK.forEach((a, i) => {
    const b = BLOCK[(i + 1) % BLOCK.length], dx = b[0] - a[0], dy = b[1] - a[1], k = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)), d = Math.hypot(a[0] + dx * k - x, a[1] + dy * k - y);
    if (d < near) { near = d; best = reach[i] + k * Math.hypot(dx, dy); }
  });
  return best;
};
const walk = (from: number, to: number): Pt[] => {
  const between = [-1, 0, 1].flatMap((lap) => reach.map((r, i) => [r + lap * LAP, i])).filter(([r]) => r > from + 1e-6 && r < to - 1e-6);
  return [onEdge(from), ...between.map(([, i]) => BLOCK[i]), onEdge(to)];
};
const inside = ([x, y]: Pt) => x >= 0 && x <= S && y >= 0 && y <= S && !(x > S - R && y > S - R && Math.hypot(x - S + R, y - S + R) > R);

// The mark's cut: straight in from the top, a quarter turn one way, a quarter turn the other, straight on. `d` slides it
// down and to the left, which gives the corner more.
const C = S - R, TURN = 32.105, BACK = C - TURN;
const cutAt = (d: number): Pt[] => [[C - TURN - d, -200], ...quarter(24, (a) => [C - d - TURN * Math.cos(a), d + TURN * Math.sin(a)]), ...quarter(24, (a) => [C - d + BACK * Math.sin(a), C + d - BACK * Math.cos(a)]).slice(1), [C - d + BACK, 300]];
export const cutBlock = kept1((d: number) => {
  const line = cutAt(d), path: Pt[] = [];
  const cross = (a: Pt, b: Pt): Pt => { let lo = 0, hi = 1; const was = inside(a); for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (inside([mix(a[0], b[0], k), mix(a[1], b[1], k)]) === was) lo = k; else hi = k; } return [mix(a[0], b[0], hi), mix(a[1], b[1], hi)]; };
  line.forEach((p, i) => { const next = line[i + 1]; if (inside(p)) path.push(p); if (next && inside(p) !== inside(next)) path.push(cross(p, next)); });
  if (path.length < 2) return { path: [] as Pt[], kept: BLOCK, corner: [] as Pt[] };
  let from = edgeAt(path[0]); const to = edgeAt(path[path.length - 1]);
  if (from > to) from -= LAP; // the cut comes in through the left side
  return { path, kept: [...walk(to, from + LAP), ...path.slice(1, -1)], corner: [...walk(from, to), ...path.slice(1, -1).reverse()] };
});
const LEAST = -30, MOST = 80; // how far the cut can slide
/** Remembers the last few answers: a scene asks for the same cut on every frame it is still. */
function kept1<T>(work: (n: number) => T) { const known = new Map<number, T>(); return (n: number) => { let v = known.get(n); if (v === undefined) { if (known.size > 24) known.clear(); known.set(n, (v = work(n))); } return v; }; }
/** Where the cut lies when the corner is `share` of the block. */
export const slideFor = kept1((share: number) => {
  let lo = LEAST, hi = MOST;
  for (let i = 0; i < 22; i++) { const d = (lo + hi) / 2; if (area(cutBlock(d).corner) / WHOLE < share) lo = d; else hi = d; }
  return (lo + hi) / 2;
});
/** The share the corner would have if the cut ran through this point. */
export function shareThrough([x, y]: Pt) {
  const across = (d: number) => { const v = y - d; return v <= 0 ? C - TURN - d : v <= TURN ? C - d - Math.sqrt(TURN ** 2 - v ** 2) : v <= C ? C - d + Math.sqrt(Math.max(0, BACK ** 2 - (C - v) ** 2)) : C - d + BACK; };
  let lo = LEAST, hi = MOST;
  for (let i = 0; i < 22; i++) { const d = (lo + hi) / 2; if (across(d) > x) lo = d; else hi = d; }
  return area(cutBlock(lo).corner) / WHOLE;
}

/** The part of an outline on one side of a line across the corner's diagonal. */
const half = (p: Pt[], at: number, under: boolean) => p.flatMap((a, i): Pt[] => {
  const b = p[(i + 1) % p.length], da = a[0] + a[1] - at, db = b[0] + b[1] - at, ina = under ? da <= 0 : da >= 0, inb = under ? db <= 0 : db >= 0, k = da / (da - db);
  return [...(ina ? [a] : []), ...(ina !== inb ? [[mix(a[0], b[0], k), mix(a[1], b[1], k)] as Pt] : [])];
});
/** The corner broken into a piece per stock, side by side along the cut, each with its share of the area. */
export function shatter(corner: Pt[], parts: number[]) {
  const all = area(corner), sum = parts.reduce((a, b) => a + b, 0) || 1, ends = corner.map(([x, y]) => x + y);
  let rest = corner, done = 0, was = -1e3; const bands: Pt[] = []; // where each piece starts and ends along the corner's diagonal
  const bits = parts.map((part, i) => {
    done += part;
    if (i === parts.length - 1) { bands.push([was, 1e3]); return rest; }
    let lo = Math.min(...ends), hi = Math.max(...ends);
    for (let n = 0; n < 18; n++) { const at = (lo + hi) / 2; if (area(half(corner, at, true)) < (all * done) / sum) lo = at; else hi = at; }
    const piece = half(rest, lo, true); rest = half(rest, lo, false);
    bands.push([was, lo]); was = lo;
    return piece;
  });
  return { bits, bands };
}
/** Between two outlines, corner to corner: every corner of both is on the way, so either end is exact. */
function morph(p: Pt[], q: Pt[], k: number): Pt[] {
  if (k <= 0) return p; if (k >= 1) return q;
  const marks = (o: Pt[]) => { let d = 0; const at = o.map((a, i) => { const was = d, b = o[(i + 1) % o.length]; d += Math.hypot(b[0] - a[0], b[1] - a[1]); return was; }); return at.map((x) => x / d); };
  const read = (o: Pt[], at: number[], x: number): Pt => { const i = at.findLastIndex((m) => m <= x + 1e-9), a = o[i], b = o[(i + 1) % o.length], end = at[i + 1] ?? 1, f = end - at[i] < 1e-9 ? 0 : (x - at[i]) / (end - at[i]); return [mix(a[0], b[0], f), mix(a[1], b[1], f)]; };
  const mp = marks(p), mq = marks(q);
  return [...new Set([...mp, ...mq])].sort((a, b) => a - b).map((x) => { const a = read(p, mp, x), b = read(q, mq, x); return [mix(a[0], b[0], k), mix(a[1], b[1], k)]; });
}
const from = (p: Pt[], start: number) => [...p.slice(start), ...p.slice(0, start)];
export const move = (p: Pt[], x: number, y: number, k = 1): Pt[] => p.map(([u, v]) => [u * k + x, v * k + y]);

// The view: turned so the block's top edge climbs to the right, seen from above.
const VIEW = { turn: (27 * Math.PI) / 180, tilt: (54 * Math.PI) / 180 };
export const COS = Math.cos(VIEW.turn), SIN = Math.sin(VIEW.turn), FLAT = Math.sin(VIEW.tilt), RISE = Math.cos(VIEW.tilt);
type Cam = { k: number; x: number; y: number };
const seen = (u: number, v: number, z: number): Pt => [u * COS + v * SIN, (v * COS - u * SIN) * FLAT - z * RISE];
const ahead = (u: number, v: number) => v * COS - u * SIN; // larger is nearer the viewer

type Rgb = [number, number, number];
export const rgb = (hex: string): Rgb => { const h = hex.trim().slice(1), n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const css = ([r, g, b]: Rgb, a = 1) => `rgb(${r | 0} ${g | 0} ${b | 0} / ${a})`;

// The liquid's look on a plain canvas: for while the liquid is being prepared, and for a phone that cannot carry it. Dye,
// light and reflections are worked out as liquid.ts does, for a body that lies still and is round at its edge.
const RIM = 6.6, LAMP: Pt = [-0.826, -0.564]; // how round the edge is, and the way towards the light
type Dot = { u: number; v: number; x: number; y: number; turn: number; most?: number }; // a place on an outline, the way it faces there, and how far in from it another side is nearer
/** An outline in dots, its sharp corners worn round. */
function soften(p: Pt[], n = 400): Dot[] {
  const long = p.map((a, i) => { const b = p[(i + 1) % p.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); }), step = long.reduce((a, b) => a + b, 0) / n; let i = 0, gone = 0;
  let us = new Float64Array(n), vs = new Float64Array(n);
  for (let d = 0; d < n; d++) { while (i < p.length - 1 && gone + long[i] < d * step) gone += long[i++]; const a = p[i], b = p[(i + 1) % p.length], k = clamp((d * step - gone) / (long[i] || 1)); us[d] = mix(a[0], b[0], k); vs[d] = mix(a[1], b[1], k); }
  const worn = (of: Float64Array) => { const out = new Float64Array(n); let sum = 0; for (let j = -7; j < 7; j++) sum += of[(j + n) % n]; for (let d = 0; d < n; d++) { sum += of[(d + 7) % n]; out[d] = sum / 15; sum -= of[(d - 7 + n) % n]; } return out; }; // as round as the liquid's corners
  for (let turn = 0; turn < 3; turn++) { us = worn(us); vs = worn(vs); }
  return Array.from(us, (u, d) => { const a = (d || n) - 1, b = (d + 1) % n, x = vs[b] - vs[a], y = us[a] - us[b], far = Math.hypot(x, y) || 1; return { u, v: vs[d], x: x / far, y: y / far, turn: (Math.atan2(y, x) * 180) / Math.PI }; });
}
/** The same outline in as few dots as show it: close together where it turns, further apart where it is straight. */
const sparse = (o: Dot[]) => { let last: Dot | null = null; return o.filter((q) => { if (last && Math.abs(past(q.turn, last.turn - 180) - 180) < 7 && Math.hypot(q.u - last.u, q.v - last.v) < 7) return false; last = q; return true; }); };
const deepest = (q: Dot, o: Dot[]) => { let most = 1e3; for (const e of o) { const u = e.u - q.u, v = e.v - q.v, deep = -(u * q.x + v * q.y); if (deep > 0.01) most = Math.min(most, (u * u + v * v) / (2 * deep)); } return most; };
const past = (turn: number, from: number) => (((turn - from) % 360) + 360) % 360;
/** The stretches of an outline that face between `from` and `wide` degrees on. */
function facing(o: Dot[], from: number, wide: number) {
  const on = o.map((q) => past(q.turn, from) <= wide), first = on.findIndex((x, i) => x && !on[(i || o.length) - 1]), runs: Dot[][] = [];
  for (let i = 0; first >= 0 && i < o.length; i++) { const j = (first + i) % o.length; if (!on[j]) continue; if (!on[(j || o.length) - 1]) runs.push([]); runs[runs.length - 1].push(o[j]); }
  return runs.filter((r) => r.length > 2);
}
/** How much light a slope gets: `up` is the sine of its angle, `to` says if it faces the lamp (1) or away from it (-1). */
const lightOn = (up: number, to: number, h: number) => mix(0.58, 1.06, smooth((Math.sqrt(1 - up * up) * to * 0.639 + up * 0.768 + 0.55) / 1.4)) * mix(0.8, 1, smooth(h / 7)) * (1 + 0.6 * Math.max(0, -to) ** 1.6 * (1 - smooth(up / 0.75)) * smooth(h / 9));
/** What its edge reflects: for every ten degrees of the way it faces, the lowest and the highest slope that gives the light back. */
const SHEEN = [
  { from: 175, alpha: 0.68, low: [50, 42.5, 48.5, 53.5, 58, 62, 65.5, 67.5, 69.5, 71, 71.5, 72, 78, 83], high: [53, 63, 71, 76, 79, 81, 82, 83, 83.5, 84, 84, 84, 83.5, 83.5] },
  { from: 128, alpha: 0.5, low: [32, 29, 30, 32, 33], high: [40, 43.5, 45.5, 47.5, 48] },
  { from: 35, alpha: 0.32, low: [56, 50, 47.5, 45, 47], high: [57, 58.5, 57, 54, 48] },
];
type Ink = [number, number, number, number?]; // a colour, and which of the patterns it runs in
const DYE = 62, dyes = new Map<string, HTMLCanvasElement>(); // how far a pattern reaches to each side of a body's middle
const flow = (x: number, y: number, t: number) => { x *= 0.042; y *= 0.042; for (let i = 0; i < 4; i++) { const u = x + 0.62 * Math.sin(y * 1.7 + t * 0.42 + i * 1.3), v = y + 0.62 * Math.cos(x * 1.6 - t * 0.36 + i * 2.1); x = u * 1.16; y = v * 1.16; } return 0.5 + 0.5 * Math.sin(x * 1.2 + y * 1.5); };
/** liquid.ts's dyes as they lie when it starts; `k` is how far one has turned into the other. */
function dye(a: Ink, b: Ink, k: number): HTMLCanvasElement {
  const one = k <= 0 ? a : k >= 1 ? b : null, key = one ? one.join() : "", n = 64; let c = dyes.get(key); if (c && one) return c;
  if (!c) { c = document.createElement("canvas"); c.width = c.height = n; dyes.set(key, c); }
  const ctx = c.getContext("2d", { willReadFrequently: true })!; // kept out of the graphics' memory, which a phone may empty
  if (!one) { ctx.globalAlpha = 1; ctx.drawImage(dye(a, a, 0), 0, 0); ctx.globalAlpha = k; ctx.drawImage(dye(b, b, 0), 0, 0); return c; }
  const img = ctx.createImageData(n, n), [r, g, l] = one.map((v) => v! / 255), seed = one[3] ?? 1, blue = l > 0.9 && r + g < 0.1, dim = 1 - smooth((Math.max(r, g, l) - 0.16) / 0.18);
  const over = (c: number[], d: number[], from: number, x: number, most: number) => { const k = smooth((x - from) / (1 - from)) * most; return c.map((v, i) => mix(v, clamp(d[i]), k)); }, greys = (c: number[], d: number[]) => c.map((v, i) => mix(clamp(v), d[i], dim));
  const cool = greys([r * 0.35, g * 0.95 + 0.1, l * 1.05 + 0.34], [0.17, 0.21, 0.33]), warm = greys([r * 1.2 + 0.3, g * 1.2 + 0.2, l * 0.7], [0.33, 0.3, 0.37]);
  for (let i = 0; i < n * n; i++) {
    const [u, v] = [i % n, Math.floor(i / n)].map((x) => ((x + 0.5) / n - 0.5) * DYE * 2 + (blue ? S / 2 : 0)); let q = [r, g, l];
    if (blue) { const f = flow(u * 0.62, v * 0.62, 4), e = flow(v * 0.7 + 31, u * 0.7 + 31, 4.8), h = flow(u * 0.5 - 57, v * 0.5 - 57, 3.6); q = over(over(over(q, [0.02, 0, 0.5], 0.25, f, 0.85), [0.06, 0.36, 1], 0.35, e * (0.55 + 0.45 * h), 0.95), [0.05, 0.74, 1], 0.45, h * e, 0.75); }
    else { const f = flow(u * 1.15 + seed * 17, v * 1.15 + seed * 17, 4), e = flow(v * 1.3 + seed * 29, u * 1.3 + seed * 29, 5.2); q = over(over(over(q, q.map((c) => c * 0.5), 0.35, f, 0.7), cool, 0.35, e, 0.9), warm, 0.4, (1 - f) * (1 - e * 0.5), 0.9); }
    img.data.set([...q.map((c) => c * 255), 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** The painter: a canvas, its view, and the few things that can be put on the floor. */
export function painter(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d"), cam: Cam = { k: 1, x: 0, y: 0 }, pics = new Map<string, HTMLImageElement>();
  if (!ctx) throw new Error("No canvas to draw on"); // a phone short of memory can refuse one
  canvas.addEventListener("contextrestored", () => onPic()); // or take it away with what was drawn on it, and give it back empty
  let dpr = 1, w = 0, h = 0, font = "sans-serif", onPic = () => {}, ink: Record<string, Rgb> = {};
  const at = (u: number, v: number, z = 0): Pt => { const [x, y] = seen(u, v, z); return [cam.x + x * cam.k, cam.y + y * cam.k]; };
  const trace = (p: Pt[], z: number) => { ctx.beginPath(); p.forEach(([u, v], i) => { const [x, y] = at(u, v, z); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); };
  /** Draws flat on a face: (0, 0) is the point given, one unit is one of the block's. */
  const lie = (u: number, v: number, z: number, draw: () => void) => { const [x, y] = at(u, v, z), k = cam.k * dpr; ctx.save(); ctx.setTransform(COS * k, -SIN * FLAT * k, SIN * k, COS * FLAT * k, x * dpr, y * dpr); draw(); ctx.restore(); };
  /** Text where `lie` has put the pen; `most` cuts it to that length. */
  const write = (text: string, size: number, color: string, weight = 700, most = 0) => {
    ctx.font = `${weight} ${size}px ${font}`; ctx.letterSpacing = `${-0.03 * size}px`; ctx.fillStyle = color;
    if (most && ctx.measureText(text).width > most) { const all = [...text]; while (all.length && ctx.measureText(`${all.join("")}…`).width > most) all.pop(); text = `${all.join("").trimEnd()}…`; }
    ctx.fillText(text, 0, 0);
  };
  const pic = (t: string) => {
    let img = pics.get(t);
    if (!img) { img = new Image(); img.src = `/tokens/${t}.png`; img.onload = () => onPic(); pics.set(t, img); }
    return img.complete && img.naturalWidth ? img : null;
  };
  return {
    ctx, cam, at, trace, lie, write, font: () => font,
    size: () => ({ w, h }), ink: () => ink, heard: (f: () => void) => { onPic = f; },
    fit() { // the canvas's own size and the page's colours, read again when either changes
      const box = canvas.getBoundingClientRect(), look = getComputedStyle(canvas);
      dpr = Math.min(2, devicePixelRatio || 1); w = box.width; h = box.height; font = look.fontFamily;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ink = Object.fromEntries(["bg", "surface", "ink", "ink2", "seg-track", "line2", "art-kept", "art-inv", "hero", "kept", "inv", "loss"].map((n) => [n, rgb(look.getPropertyValue(`--${n}`))]));
    },
    clear() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); },
    /** What a fit of these corners into the canvas looks like, leaving `room` around it. */
    frame(corners: Spot[], room: { t: number; r: number; b: number; l: number }): Cam {
      const pts = corners.map((c) => seen(...c)), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const k = Math.min((w - room.l - room.r) / (x1 - x0), (h - room.t - room.b) / (y1 - y0));
      return { k, x: room.l + (w - room.l - room.r - (x1 + x0) * k) / 2, y: room.t + (h - room.t - room.b - (y1 + y0) * k) / 2 };
    },
    /** The point of a face, `z` up, under a point of the canvas. */
    under(x: number, y: number, z: number): Pt { const a = (x - cam.x) / cam.k, b = ((y - cam.y) / cam.k + z * RISE) / FLAT; return [a * COS - b * SIN, a * SIN + b * COS]; },
    flat(p: Pt[], color: string) { if (p.length > 2) { trace(p, 0); ctx.fillStyle = color; ctx.fill(); } },
    /** A solid that looks as the liquid does. `b` is an ink it is `k` of the way to; its dye lies around `[mu, mv]`. */
    solid(p: Pt[], z: number, tall: number, a: Ink, b = a, k = 0, [mu, mv] = middle(p)) {
      const wide = Math.sqrt(Math.abs(area(p))); if (!(wide > 0.5)) return; // a tile on its way out ends as nothing
      const all = soften(p), o = sparse(all), rim = Math.min(RIM, wide * 0.24, tall / 2), top = z + tall - rim, body = new Path2D();
      const spot = (q: Dot, slope: number, base = top, more = 0) => { // on the edge where it slopes so, or where the next side is met before that
        const most = (q.most ??= deepest(q, o)), s = Math.min((slope * Math.PI) / 180, most < rim ? Math.acos(1 - most / rim) : 9), by = Math.min(most, rim * (1 - Math.cos(s)) + more); return at(q.u - q.x * by, q.v - q.y * by, base + rim * Math.sin(s));
      };
      // the light on its sides, from the one nearest the lamp to the one furthest from it: only those that can be seen from here
      const away = (q: Dot) => -q.u * LAMP[0] - q.v * LAMP[1], first = o.reduce((a, q) => (away(q) < away(a) ? q : a)), far = Math.max(...o.map(away)) - away(first);
      const side = o.filter((q) => ahead(q.x, q.y) > 0).map((q) => [(away(q) - away(first)) / far, q.x * LAMP[0] + q.y * LAMP[1]]).sort((a, b) => a[0] - b[0]), lit = [side[0], side[side.length - 1]];
      while (lit.length < 7) { // the few places where the light turns most: a phone draws a gradient of more than 8 colours another, slower way
        const off = side.map(([x, to]) => { const i = Math.max(1, lit.findIndex((l) => l[0] >= x)), [a, b] = [lit[i - 1], lit[i]]; return Math.abs(mix(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0] || 1))) - to); }), most = Math.max(...off);
        if (most < 0.05) break; lit.push(side[off.indexOf(most)]); lit.sort((a, b) => a[0] - b[0]);
      }
      const gx = -LAMP[0] * COS - LAMP[1] * SIN, gy = (LAMP[0] * SIN - LAMP[1] * COS) / FLAT, run = (far * cam.k) / (gx * gx + gy * gy);
      // thin layers from the floor up, in grey: how much light each gets
      const layer = (slope: number, on: number, base: number) => {
        const path = new Path2D(), up = Math.sin((on * Math.PI) / 180), [x, y] = spot(first, slope, base), light = ctx.createLinearGradient(x, y, x + gx * run, y + gy * run);
        for (const q of o) path.lineTo(...spot(q, slope, base)); path.closePath();
        for (const [where, to] of lit) { const grey = 255 * Math.min(1, lightOn(up, to, base - z + rim * up)); light.addColorStop(where, css([grey, grey, grey])); }
        ctx.fillStyle = light; ctx.fill(path); body.addPath(path);
      };
      layer(-36, -27, z + rim); layer(-18, -9, z + rim); for (let h = rim; h < tall - rim; h += rim) layer(0, 0, z + h);
      const steps = Math.round(clamp((rim * cam.k * dpr) / 3, 4, 12)); for (let i = 0; i <= steps; i++) layer((i / steps) * 90, Math.min(90, ((i + 0.5) / steps) * 90), top);
      ctx.save(); ctx.clip(body); ctx.globalCompositeOperation = "multiply"; lie(mu, mv, z + tall, () => ctx.drawImage(dye(a, b, k), -DYE, -DYE, DYE * 2, DYE * 2)); ctx.restore();
      const white = (alpha: number) => { ctx.fillStyle = css([255, 255, 255], alpha * (ink.bg[0] < 60 ? 0.78 : 1)); ctx.fill(); };
      for (const { from, alpha, low, high } of SHEEN) for (const run of facing(all, from, (low.length - 1) * 10)) {
        const slope = (q: Dot, of: number[]) => { const x = past(q.turn, from) / 10, i = Math.min(Math.floor(x), of.length - 2); return mix(of[i], of[i + 1], x - i); };
        ctx.beginPath(); for (const q of run) ctx.lineTo(...spot(q, slope(q, low))); for (const q of run.reverse()) ctx.lineTo(...spot(q, slope(q, high))); white(alpha);
      }
      for (const run of facing(all, 215, 100)) { // along its back the window reaches onto the top
        const deep = (k: number) => spot(run[Math.round((run.length - 1) * k)], 90, top, Math.min(17, wide * 0.36, run.length * 0.55 * Math.hypot(all[1].u - all[0].u, all[1].v - all[0].v)));
        ctx.beginPath(); for (const q of run) ctx.lineTo(...spot(q, 84)); ctx.bezierCurveTo(...deep(0.8), ...deep(0.2), ...spot(run[0], 84)); white(0.42);
      }
    },
    /** A token's picture once it has loaded; what waits for it is drawn again then. */
    pic,
    /** A round logo lying on a face, `r` its radius. */
    logo(t: string, u: number, v: number, z: number, r: number, alpha = 1, ring = true) {
      if (alpha <= 0.01 || r * cam.k < 4) return;
      const img = pic(t); if (!img) return;
      lie(u, v, z, () => { ctx.globalAlpha = alpha; if (ring) { ctx.beginPath(); ctx.arc(0, 0, r * 1.09, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); } ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.clip(); ctx.drawImage(img, -r, -r, r * 2, r * 2); });
    },
  };
}

/** `rule` is the share the rule asks for; the weekly limit can leave less than that to `buys`. */
export type Cut = { pay: number; kept: number; rule: number; buys: { t: string; name: string; usd: number }[] };
const HELD = 2.13; // the moment the hand sets the split on: the corner is broken by stock but has not left
const DROP = 300, NEAR = 20; // how high a payment comes from, and how far in front of the block the tiles lie
/** Dollars, whole where they are whole; under a dollar with every digit there is. */
export const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: n < 1 ? 4 : 2 })}`;

/** A figure and its USDC mark for the block's face, as large as the face allows beside the corner that is gone. */
export function figure(p: ReturnType<typeof painter>, text: string, corner: Pt[]) {
  p.ctx.font = `720 10px ${p.font()}`;
  const long = (p.ctx.measureText(text).width / 10) * 0.97 + 0.92; let size = 19; // the logo and its gap take 0.92 of the size
  const fits = (z: number) => { const top = S - 9 - z * 0.82, right = 7 + long * z; return right <= S - 7 && !(corner.length && hits(corner, right + 2, top - 2)); };
  while (size > 6 && !fits(size)) size -= 0.5;
  const usdc = p.pic("USDC");
  return {
    key: `${text}|${size}|${!!usdc}|${p.font()}`,
    draw(c: CanvasRenderingContext2D) { if (usdc) { c.save(); c.beginPath(); c.arc(7 + size * 0.36, S - 9 - size * 0.36, size * 0.36, 0, 7); c.clip(); c.drawImage(usdc, 7, S - 9 - size * 0.72, size * 0.72, size * 0.72); c.restore(); } c.font = `740 ${size}px ${p.font()}`; c.letterSpacing = `${-0.03 * size}px`; c.fillStyle = "#fff"; c.fillText(text, 7 + size * 0.92, S - 9); },
    solid(z: number) { p.logo("USDC", 7 + size * 0.36, S - 9 - size * 0.36, z, size * 0.36, 1, false); p.lie(7 + size * 0.92, S - 9, z, () => p.write(text, size, "#fff", 720)); },
  };
}

const REST = 45, DOZE = 20_000; // milliseconds between frames at rest, and without a touch before it stops
const STIR = ["pointermove", "pointerdown", "touchmove", "scroll", "keydown"] as const;
/** A scene's frames. `step` moves it on and says whether it is still moving; `draw` paints it, and is told whether anything
 * has moved since the last time. A solid stops when it has arrived. A liquid keeps flowing, but costs as little as it can:
 * about 20 frames a second at rest, none off the screen, never more than about 90, and when the page has been left alone
 * for a while it slows to a stop until someone touches, scrolls or types. */
export function loop(canvas: HTMLCanvasElement, liquid: Liquid | null, still: () => boolean, step: (dt: number) => boolean, draw: (dt: number, full: boolean, moved: boolean) => void) {
  let raf = 0, nap = 0, last = 0, time = 0, owed = 0, pace = 1, wasBusy = false, wasQuick = false, dirty = true, inside = false, near = true, gone = false, stirred = performance.now(), felt: Pt = [0, 0]; // gone: a stopped scene stays stopped, whatever loads late
  const next = (rest: boolean) => { if (rest) nap = window.setTimeout(() => { nap = 0; raf = requestAnimationFrame(tick); }, REST); else raf = requestAnimationFrame(tick); };
  const tick = (now: number) => {
    raf = 0; inside = true;
    const dt = clamp((now - last) / 1000, 0, 0.1), busy = step(Math.min(dt, 0.05)); last = now;
    const quick = busy || !!liquid?.lively(time), doze = !quick && now - stirred > DOZE;
    pace = clamp(pace + (doze ? -dt / 2.5 : dt / 0.4)); time += dt * pace; owed += dt; dirty ||= busy || wasBusy;
    if (near) liquid?.begin();
    const flows = !!liquid?.ready(), skip = !!liquid && (flows ? owed < 0.0105 : !dirty); // a 120 Hz screen gets 60
    if (!skip) { const moved = dirty; dirty = false; draw(owed, quick && wasQuick, moved); owed = 0; wasBusy = busy; wasQuick = quick; }
    inside = false;
    if (busy || dirty || (flows && near && !still() && (pace > 0 || !doze))) next(!quick && !dirty && !skip);
  };
  const start = () => { if (raf || inside || gone) return; clearTimeout(nap); nap = 0; last = performance.now(); raf = requestAnimationFrame(tick); };
  const wake = () => { dirty = true; stirred = performance.now(); start(); }; // something about the scene has changed
  const stir = () => { stirred = performance.now(); if (near && pace < 1) start(); };
  if (liquid) for (const e of STIR) addEventListener(e, stir, { passive: true });
  const watch = liquid && new IntersectionObserver(([e]) => { const was = near; near = e.isIntersecting && e.intersectionRatio > 0.06; if (near && !was) wake(); }, { threshold: [0, 0.07, 0.2] }); watch?.observe(canvas);
  document.fonts?.ready.then(wake); liquid?.heard(wake);
  return {
    wake, time: () => time,
    /** A finger or pointer on the surface: it leaves rings, larger where it presses. */
    touch(q: Pt, press: boolean) { if (!liquid || (!press && Math.hypot(q[0] - felt[0], q[1] - felt[1]) < 7)) return; felt = q; liquid.ring(q[0], q[1], press ? 1.5 : 0.42, time); stirred = performance.now(); start(); },
    stop() { gone = true; cancelAnimationFrame(raf); clearTimeout(nap); raf = nap = 0; watch?.disconnect(); for (const e of STIR) removeEventListener(e, stir); },
  };
}

export type Spot = [number, number, number];
/** Lays the tiles out in front of the block or beside it, however many to a row: whichever shows everything largest. */
function places(sides: number[], small: boolean, fit: (corners: Spot[]) => number) {
  const a = Math.max(...sides, 1), few = sides.length <= 4, line = small ? 7.4 : 5.6, words = few && a >= 21 && (!small || sides.length < 3) ? line * 2.7 : few && a >= 12.5 ? line * 1.45 : 0, gap = a >= 21 ? 14 : 8, row = a + words + 11; // 11: a tile hides that much of the floor behind it
  const block: Spot[] = [[0, 0, DEEP], [S + 7, -7, DEEP], [0, S, 0], [S, S, 0]];
  let best = { score: 0, at: [] as Pt[], corners: block };
  for (let per = 1; per <= sides.length; per++) for (const beside of [false, true]) {
    const deep = Math.ceil(sides.length / per) * row - 11, u0 = beside ? S + NEAR + 4 : 0, v0 = beside ? Math.max(0, S - deep) : S + NEAR;
    const at = sides.map((_, i): Pt => [u0 + (i % per) * (a + gap), v0 + Math.floor(i / per) * row]);
    const corners = [...block, ...at.flatMap(([u, v]): Spot[] => [[u, v, DEEP], [u + a, v, DEEP], [u, v + a + words, 0], [u + a, v + a + words, 0]])], score = fit(corners);
    if (score > best.score) best = { score, at, corners };
  }
  return { ...best, words, line };
}

/**
 * The stage. Its clock runs 0 to 3, whether time, the hand or the scroll moves it: 0 the rule marked out on the floor ·
 * 1 the payment has landed on it, whole · 2 the rule has cut it (the mark) · 3 the corner's pieces lie in their places.
 */
export function createStage(canvas: HTMLCanvasElement, pool?: HTMLCanvasElement | null) {
  const p = painter(canvas), { ctx, cam } = p, liquid = pool ? createLiquid(pool) : null; // with a second canvas the payment is a liquid; the first keeps the floor
  const LAND = liquid ? 0.5 : 0.84; // when the payment touches the floor: a liquid needs the rest of the beat to spread
  type Piece = { t: string; name: string; usd: number; share: number; to: number; // its part of what is invested, now and where it is heading
    u: number; v: number; a: number; born: number; tu: number; tv: number; ta: number };
  let still = false, grip = false, first = true, pay = 0, kept = 0, invested = 0, asked = 0, share = 0, words = 0, line = 5.6, drag = false; // words: the room under a tile for its name and amount; line: the size they are written at
  let clock = 3, want = 3, how: "rest" | "play" | "go" | "scroll" = "rest", played = 0;
  let pieces: Piece[] = [], aim: Cam = { ...cam }, room = { t: 24, r: 24, b: 24, l: 24 };

  function arrange() {
    const { w, h } = p.size(); if (w <= room.l + room.r || h <= room.t + room.b) return; // a page in a tab behind another has no size yet
    const live = pieces.filter((x) => x.to > 0), sides = live.map((x) => Math.max(9, S * Math.sqrt(x.to * invested))), out = places(sides, w < 500, (corners) => p.frame(corners, room).k);
    ({ words, line } = out);
    live.forEach((x, i) => { x.ta = sides[i]; [x.tu, x.tv] = out.at[i]; if (!x.a) { x.a = x.ta; x.u = x.tu; x.v = x.tv; } });
    aim = p.frame(out.corners, room);
    if (first || still) Object.assign(cam, aim);
  }

  let poured: Pour | null = null; // what was last handed to the liquid: while nothing moves only its light and dye do
  function draw(dt = 0, full = false, moved = true) {
    if (!moved && liquid?.ready()) { if (poured) liquid.frame({ ...poured, time: turns.time() }, dt, full); return; }
    const ink = p.ink(), blue = ink.hero, t = clock;
    p.clear();
    const cut = cutBlock(slideFor(Math.max(0.0012, share))), some = share > 0.0005, live = pieces.filter((x) => x.share > 0.0004), n = live.length, gone = live.map((x, i) => clamp(Math.min(x.born, (t - 2 - 0.13 - (n > 1 ? (0.37 * i) / (n - 1) : 0)) / 0.5))); // how far each piece is on its way
    // the floor: the rule marked out, and a place for each stock. Each is there until something lies on it
    const bare = pay > 0 ? 1 - smooth((t - LAND) / 0.3) : 1, marked = asked > 0 ? cutBlock(slideFor(asked)).corner : [];
    if (bare > 0) { p.flat(BLOCK, css(ink["art-kept"], bare)); p.flat(marked, css(ink["art-inv"], bare)); }
    live.forEach((x, i) => { if (gone[i] < 1) p.flat(move(BLOCK, x.u, x.v, x.a / S), css(ink["seg-track"], Math.min(1, x.share / Math.max(1e-6, x.to || x.share)) * (1 - smooth((gone[i] - 0.6) / 0.4)))); });
    const early = 1 - smooth(t / 0.5); // before the payment covers it, the floor says the rule
    if (early > 0) {
      const say = (text: string, u: number, v: number, size: number, color: Rgb) => p.lie(u, v, 0, () => p.write(text, size, css(color, early)));
      say(`${Math.round((1 - asked) * 100)}%`, 7, S - 9, asked > 0.6 ? 11 : 19, ink.kept); if (marked.length && asked > 0.08) { const [u, v] = centroid(marked); say(`${Math.round(asked * 100)}%`, u - 8, v + 3, 11, ink.inv); }
      for (const x of live) p.logo(x.t, x.u + x.a / 2, x.v + x.a / 2, 0, x.a * 0.27, 0.45 * early, false);
    }
    // the block: falls with its full weight, gives a little, recovers
    const fall = clamp(t / LAND), up = t < 1 ? DROP * (1 - fall * fall) : 0, tall = DEEP * (1 - 0.16 * Math.sin(Math.PI * clamp((t - LAND) / 0.16)));
    const run = smooth((t - 1) / 0.55), away = smooth((t - 1.55) / 0.45), broke = clamp((t - 2) / 0.12);
    drag = false;
    if (t <= 0 || pay <= 0) { liquid?.clear(); poured = null; return; }
    const off: Pt = [6.5 * away, -6.5 * away], hop = 8 * Math.sin(Math.PI * away);
    const { bits, bands } = away > 0 && some ? shatter(cut.corner, live.map((x) => x.share)) : { bits: [] as Pt[][], bands: [] as Pt[] };
    const flying = live.map((x, i) => {
      const go = gone[i], e = smooth(go), bit = bits[i] ?? [], mid = bit.length ? middle(bit) : ([S, 0] as Pt), lean = (i - (n - 1) / 2) * 1.5 * smooth(broke);
      const lo = bit.reduce((b, q, j) => (q[0] + q[1] * 1.01 < bit[b][0] + bit[b][1] * 1.01 ? j : b), 0), here: Pt = [mix(mid[0] + off[0] + lean * 0.7, x.u + x.a / 2, e), mix(mid[1] + off[1] + lean * 0.7, x.v + x.a / 2, e)];
      const shape = move(morph(move(from(bit, lo), -mid[0], -mid[1]), move(BLOCK, -x.a / 2, -x.a / 2, x.a / S), smooth((go - 0.08) / 0.7)), ...here);
      const c = bit.length ? centroid(bit) : mid, spot: Pt = [here[0] + (c[0] - mid[0]) * (1 - e), here[1] + (c[1] - mid[1]) * (1 - e)];
      return { x, go, shape, spot, here, mid, band: bands[i] ?? [-1e3, 1e3], wide: Math.max(0, ...bit.map((q) => Math.hypot(q[0] - mid[0], q[1] - mid[1]))), z: 4 * go * (1 - go) * 46 + (go > 0 ? 0 : hop), r: mix(Math.sqrt(Math.max(0, area(bit))) * 0.25, x.a * 0.28, e) };
    }).filter((f) => f.shape.length > 2);
    const cents = (n: number) => (pay < 10 ? Math.round(n * 1000) / 1000 : Math.round(n)); // while it is counting
    const left = Math.abs(share - invested) < 0.001 ? kept : cents(pay * (1 - share)), face = figure(p, money(away > 0 ? (away < 1 ? cents(mix(pay, left, away)) : left) : pay), away > 0 && some ? cut.corner : []);
    // the handle: the payment bar's own, on the cut, once the block can be dragged
    const held = how === "go" && want === HELD, show = held ? 1 : how === "play" ? 0 : smooth((t - 2.75) / 0.25);
    drag = grip && some && show > 0 && cut.path.length > 6;
    const i0 = Math.floor(cut.path.length / 2), [gu, gv] = cut.path[i0] ?? [0, 0], turn = drag ? Math.atan2(cut.path[i0 + 2][1] - cut.path[i0 - 2][1], cut.path[i0 + 2][0] - cut.path[i0 - 2][0]) : 0;
    const label = (f: (typeof flying)[number]) => { // a landed piece's name and amount, on the floor in front of it
      if (f.go < 1 || !words || f.x.to <= 0) return;
      const u = f.x.u + 0.6, low = f.x.v + f.x.a, a = clamp((t - 2.7) / 0.3) * f.x.born, both = words > line * 2;
      if (both) p.lie(u, low + line * 1.18, 0, () => p.write(f.x.name, line * 0.9, css(ink.ink2, a), 600));
      p.lie(u, low + line * (both ? 2.28 : 1.14), 0, () => p.write(money(f.x.usd), line, css(ink.ink, a), 700));
    };
    if (liquid?.ready()) {
      flying.forEach(label);
      const melt = clamp((t - LAND) / 0.3), air = t < LAND ? 1 : (1 - melt) ** 3, splash = clamp((t - LAND) / 0.44), string = clamp((t - 1.55) / 0.42);
      const beads: Pour["beads"] = [];
      if (splash > 0 && splash < 1) for (let i = 0; i < 7; i++) { const turn = i * 0.93 + 0.3, far = 34 + (26 + 7 * (i % 3)) * Math.sin(Math.PI * splash); beads.push([42 + Math.cos(turn) * far, 42 + Math.sin(turn) * far, 4 + 4 * splash * (1 - splash) * (17 + 8 * (i % 3)), (2.4 + (i % 3) * 0.7) * Math.min(1, splash * 7, (1 - splash) * 5)]); }
      if (string > 0 && string < 1 && some) for (const k of [0.24, 0.5, 0.76]) { const [u, v] = cut.path[Math.floor((cut.path.length - 1) * k)]; beads.push([u + off[0] * 0.5, v + off[1] * 0.5, 7 + hop * 0.5, 2.7 * Math.sin(Math.PI * string)]); } // what the strings leave as they snap
      poured = {
        cam, view: [COS, SIN, FLAT, RISE], time: turns.time(), dark: ink.bg[0] < 60, still, main: { key: "main", x: 0, y: 0, z: up, air },
        slide: slideFor(Math.max(0.0012, share)), ends: cut.path.length ? [cut.path[0][0] + cut.path[0][1], cut.path[cut.path.length - 1][0] + cut.path[cut.path.length - 1][1]] : [0, 1],
        run: some ? clamp((t - 1) / 0.55) : 0, away: some ? away : 0, broke: some ? broke : 0, off: [...off, hop], beads,
        drops: flying.map((f): Drop => ({ key: f.x.t, x: f.here[0], y: f.here[1], z: f.z, side: f.x.a, from: f.mid, band: f.band as Pt, logoAt: [f.spot[0] - f.here[0], f.spot[1] - f.here[1]], reach: Math.max(0.5, f.r), bound: Math.max(f.go < 1 ? f.wide : 0, f.x.a * 0.72) + 12, tile: smooth((f.go - 0.12) / 0.6), ball: f.go > 0 && f.go < 1 ? 0.94 * Math.sin(Math.PI * f.go) ** 0.7 : 0, merge: 0, hue: rgb(HUE[f.x.t] ?? "#04a668").map((c) => c / 255) as Rgb, logo: f.x.t })),
        grip: [gu - 1, gv + 1, turn, drag ? show * (held ? 1.16 : 1) : 0],
        face: { key: face.key, alpha: clamp(1 - air * 2.2), draw: face.draw },
      };
      liquid.frame(poured, dt, full);
      return;
    }
    const mid = S / 2, hues = flying.map((f, i): Ink => [...rgb(HUE[f.x.t] ?? "#04a668"), i + 1]), green: Ink = [...ink.inv, 3];
    const block = () => {
      p.solid(away > 0 && some ? cut.kept : BLOCK, up, tall, blue, blue, 0, [mid, mid]);
      if (run > 0 && away <= 0 && some) { // the cut runs along its curve before the corner lets go
        ctx.beginPath(); cut.path.slice(0, Math.max(2, Math.ceil(cut.path.length * run))).forEach(([u, v], i) => { const q = p.at(u, v, tall); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); });
        ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, cam.k * 0.6); ctx.lineCap = "round"; ctx.stroke();
      }
      face.solid(up + tall);
      if (drag) { const big = held ? 1.14 : 1; p.lie(gu - 1, gv + 1, DEEP + 1.4, () => { ctx.globalAlpha = show; ctx.rotate(turn); ctx.scale(big, big); ctx.beginPath(); ctx.roundRect(-8, -2.6, 16, 5.2, 2.6); ctx.fillStyle = "#fff"; ctx.fill(); ctx.strokeStyle = "#080e1b"; ctx.lineWidth = 0.9; ctx.stroke(); }); }
    };
    const whole = away > 0 && some && broke <= 0; // the corner is one piece, the mark's own, until it breaks by stock
    const piece = (f: (typeof flying)[number], i: number) => {
      p.solid(f.shape, f.z, DEEP, green, hues[i], broke);
      p.logo(f.x.t, ...f.spot, f.z + DEEP, f.r, broke);
      label(f);
    };
    // whatever is behind first; a piece above the block's top is in front of it
    [...(whole ? [{ near: ahead(S, 0), draw: () => p.solid(move(cut.corner, ...off), hop, DEEP, blue, green, away, [mid + off[0], mid + off[1]]) }] : flying.map((f, i) => ({ near: f.z > DEEP ? 500 + f.z : ahead(...f.spot), draw: () => piece(f, i) }))), { near: ahead(30, 54), draw: block }].sort((a, b) => a.near - b.near).forEach((o) => o.draw());
  }

  // The payment played through: when each stretch of the clock starts and ends, in seconds.
  const PLAY = liquid ? [[0, 1.15, 0, 1], [1.45, 2.75, 1, 2], [2.95, 4.75, 2, 3]] : [[0, 0.62, 0, 1], [0.95, 1.95, 1, 2], [2.2, 3.9, 2, 3]];
  function step(dt: number) {
    let busy = false;
    const near = (a: number, b: number, k: number, eps: number) => { if (still || Math.abs(b - a) < eps) return b; busy = true; return a + (b - a) * (1 - Math.exp(-dt * k)); };
    if (still) clock = want;
    else if (how === "play") { played += dt; const leg = PLAY.findLast(([s]) => played >= s)!; clock = mix(leg[2], leg[3], clamp((played - leg[0]) / (leg[1] - leg[0]))); if (clock >= 3) how = "rest"; busy = true; }
    else if (how === "go") { const by = dt * (want < clock ? 2.6 : 1.05); clock = Math.abs(want - clock) <= by ? want : clock + Math.sign(want - clock) * by; if (clock !== want) busy = true; }
    else if (how === "scroll") clock = near(clock, want, 11, 0.0015);
    share = near(share, how === "go" && want === HELD ? asked : invested, 13, 0.0002); // the cut follows the hand; let go, and a weekly limit that binds pushes it back
    for (const x of pieces) {
      x.share = near(x.share, x.to, 13, 0.00015); x.a = near(x.a, x.to ? x.ta : 0, 12, 0.02); x.u = near(x.u, x.tu, 12, 0.02); x.v = near(x.v, x.tv, 12, 0.02);
      if (x.born < 1) { x.born = still ? 1 : Math.min(1, x.born + dt / 0.75); busy = true; }
    }
    pieces = pieces.filter((x) => x.to > 0 || x.share > 0.0004);
    for (const c of ["k", "x", "y"] as const) cam[c] = near(cam[c], aim[c], 9, c === "k" ? 0.002 : 0.1);
    return busy;
  }
  const turns = loop(canvas, liquid, () => still, step, draw), wake = turns.wake;
  p.heard(wake);

  return {
    set(next: Cut) {
      pay = next.pay; kept = next.kept; asked = next.rule; invested = pay > 0 ? next.buys.reduce((a, b) => a + b.usd, 0) / pay : 0;
      const now = new Map(pieces.map((x) => [x.t, x])), all = next.buys.reduce((a, b) => a + b.usd, 0) || 1;
      pieces = [...next.buys.filter((b) => b.usd > 0).map((b) => { const x = now.get(b.t); now.delete(b.t); return x ? Object.assign(x, { usd: b.usd, to: b.usd / all }) : { ...b, share: first ? b.usd / all : 0, to: b.usd / all, u: 0, v: 0, a: 0, born: first ? 1 : 0, tu: 0, tv: 0, ta: 0 }; }), ...[...now.values()].map((x) => Object.assign(x, { to: 0 }))];
      if (first) share = invested;
      arrange(); if (p.size().w) first = false; wake();
    },
    /** The page's size or colours changed. */
    fit(around: typeof room) { room = around; p.fit(); liquid?.fit(p.size().w, p.size().h); arrange(); Object.assign(cam, aim); if (pieces.length) first = false; draw(); wake(); },
    options(o: { still?: boolean; grip?: boolean }) { if (o.still !== undefined) still = o.still; if (o.grip !== undefined) grip = o.grip; wake(); },
    hold(on: boolean) { how = "go"; want = on ? HELD : 3; wake(); },
    play() { if (still) return; how = "play"; played = 0; clock = 0; want = 3; wake(); },
    /** The scroll's own place on the clock. */
    scroll(to: number) { if (to === want && how !== "go") return; how = "scroll"; want = to; wake(); },
    /** The share a drag to this point asks for, or null when it is not on the block. */
    grab(x: number, y: number, anywhere = false) { const q = p.under(x, y, DEEP); return drag && (anywhere || (q[0] > -8 && q[0] < S + 14 && q[1] > -14 && q[1] < S + 6)) ? shareThrough(q) : null; },
    touch(x: number, y: number, press = false) { if (!still) turns.touch(p.under(x, y, DEEP), press); },
    stop() { turns.stop(); liquid?.stop(); },
  };
}
export type Stage = ReturnType<typeof createStage>;
const hits = (p: Pt[], x: number, y: number) => p.reduce((on, [x0, y0], i) => { const [x1, y1] = p[(i + 1) % p.length]; return y0 > y !== y1 > y && x < ((x1 - x0) * (y - y0)) / (y1 - y0) + x0 ? !on : on; }, false);

/** The pay page's stage: one whole payment and two places, the payer's and theirs. It lies on the first until it is sent,
 * lifts while the wallet is asked, waits between them while Base confirms, and is set down on the second once it has. */
export function createSend(canvas: HTMLCanvasElement, pool?: HTMLCanvasElement | null) {
  const p = painter(canvas), { cam } = p, APART = 122, liquid = pool ? createLiquid(pool) : null;
  let place = 0, high = 0, to = 0, lift = 0, still = false, names = ["You", ""], landed = 1, air = 0;
  let poured: Pour | null = null;
  function draw(dt = 0, full = false, moved = true) {
    if (!moved && poured && liquid?.ready()) return liquid.frame({ ...poured, time: turns.time() }, dt, full);
    const ink = p.ink(), done = smooth(place), u = done * APART, z = high * (liquid ? 9 : 14) + 4 * place * (1 - place) * 34, tall = DEEP * (1 - 0.16 * Math.sin(Math.PI * landed)), line = p.size().w < 500 ? 12.5 : 8.6;
    p.clear();
    [0, 1].forEach((i) => {
      p.flat(move(BLOCK, i * APART, 0), css(ink["seg-track"], i ? 1 - done : done)); // the place it does not lie on
      p.lie(i * APART + 1, S + 5 + line, 0, () => p.write(names[i], line, css(ink[(i ? done > 0.5 : done <= 0.5) ? "ink" : "ink2"]), 650, S + 6));
    });
    if (liquid?.ready()) {
      const usdc = p.pic("USDC");
      poured = {
        cam, view: [COS, SIN, FLAT, RISE], time: turns.time(), dark: ink.bg[0] < 60, still, main: { key: "main", x: u, y: 0, z, air: smooth(air) }, slide: 0, ends: [0, 1], run: 0, away: 0, broke: 0, off: [0, 0, 0], drops: [], beads: [], grip: [0, 0, 0, 0],
        face: { key: `usdc|${!!usdc}`, alpha: clamp(1 - air * 1.4), draw: (c) => { if (usdc) { c.beginPath(); c.arc(38, 42, 20, 0, 7); c.clip(); c.drawImage(usdc, 18, 22, 40, 40); } } },
      };
      liquid.frame(poured, dt, full);
      return;
    }
    const here = move(BLOCK, u, 0);
    p.solid(here, z, tall, ink.hero); p.logo("USDC", u + 38, 40, z + tall, 21, 1, false);
  }
  const turns = loop(canvas, liquid, () => still, (dt) => {
    let busy = false;
    const run = (a: number, b: number, s: number) => { if (still || a === b) return b; busy = true; return Math.abs(b - a) <= dt / s ? b : a + (Math.sign(b - a) * dt) / s; };
    const was = place; place = run(place, to, 1.05); high = run(high, lift, 0.35); if (was !== place && place === 1) landed = 0; landed = run(landed, 1, 0.16);
    air = run(air, lift && to ? 1 : lift ? 0.42 : place > 0 && place < 0.94 ? 1 : 0, 0.34); // it draws itself up while the wallet is asked, flies as a drop, and spreads where it is set down
    return busy;
  }, draw), wake = turns.wake;
  p.heard(wake);
  return {
    show(state: "idle" | "asking" | "sent" | "paid", them: string, quiet: boolean) { still = quiet; names = ["You", them]; to = state === "paid" ? 1 : state === "sent" ? 0.5 : 0; lift = state === "asking" || state === "sent" ? 1 : 0; if (state === "idle") place = 0; wake(); },
    fit(around: { t: number; r: number; b: number; l: number }) { p.fit(); liquid?.fit(p.size().w, p.size().h); Object.assign(cam, p.frame([[0, 0, DEEP + 10], [0, S + 18, 0], [APART + S, 0, DEEP + 10], [APART + S, S + 18, 0]], around)); draw(); wake(); },
    touch(x: number, y: number, press = false) { if (!still) turns.touch(p.under(x, y, DEEP), press); },
    stop() { turns.stop(); liquid?.stop(); },
  };
}
