// The Catchstitch logo animation, ported from design/logo/concept-1-catchstitch-v2.html.
// One clock in milliseconds drives every track. Beats: arrive (1500), wind (2300), tighten (3700), thread (4400),
// letters (5100), hold (5900). "Once" plays 1500 to 5900 and ends on the finished mark; the page shows the
// static mark before, after, and always under reduced motion.
export const RIM_D = "M4 20C22 37 46 49 72 48C81 48 89 45 96 40C86 53 76 60 61 59C37 58 15 43 4 20Z";
export const BASE_D = "M8 45C24 59 43 69 63 67C75 66 84 62 91 57C81 73 65 82 48 80C29 78 14 65 8 45Z";
export const REED_D = "M82 15C89 32 87 49 75 63C60 81 38 87 17 78C37 77 57 65 68 49C76 37 80 24 82 15Z";
export const ONCE_FROM = 1500, ONCE_TO = 5900;

type Ring = { cx: number; cy: number; rx: number; ry: number; phi?: number };
const NS = "http://www.w3.org/2000/svg";
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const clamp = (u: number) => Math.min(1, Math.max(0, u));
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const smooth = (u: number) => u * u * (3 - 2 * u);
const out = (u: number) => 1 - Math.pow(1 - u, 4);
const inOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(2 - 2 * u, 3) / 2);
const mix = (a: number, b: number, u: number) => a + (b - a) * u;

// Five payments. Each strand's length is its size; the last 22% of it is the invested share (accent).
const SHARE = 0.22;
const BOWL: Ring[] = [
  { cx: 50, cy: 30.0, rx: 44.0, ry: 11.9 },
  { cx: 50, cy: 41.5, rx: 39.9, ry: 10.8 },
  { cx: 50, cy: 49.3, rx: 31.1, ry: 8.4 },
  { cx: 50, cy: 54.1, rx: 20.7, ry: 5.6 },
  { cx: 50, cy: 56.5, rx: 10.6, ry: 2.9 },
];
const LEN = [200, 150, 230, 120, 170].map((d) => d * DEG);
const START = [-40, 60, 150, 240, 320].map((d) => d * DEG);
const REST_AT = [46, 50, 44, 11, 17].map((d) => d * DEG); // where each invested share stops: on the reed's line
const RIM_FIT: Ring = { cx: 50, cy: 25, rx: 47, ry: 26, phi: 10 * DEG };
const BASE_FIT: Ring = { cx: 50, cy: 52, rx: 42, ry: 21, phi: 8 * DEG };
const FIT = [RIM_FIT, RIM_FIT, BASE_FIT, BASE_FIT, BASE_FIT];
const DASH_AT = [0.2, 0.32, 0.44, 0.56, 0.68];
const FEED_AT = [0.29, 0.37, 0.45, 0.54, 0.64]; // how far the reed has threaded when it reaches each dash
const REED = [[[82, 15], [84.5, 28], [81.5, 43], [71.5, 56]], [[71.5, 56], [58.5, 73], [37.5, 82], [17, 78]]];
const cubic = (p: number[][], t: number) => [0, 1].map((k) => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k]);
const reedPoint = (u: number) => (u < 0.5 ? cubic(REED[0], u * 2) : cubic(REED[1], u * 2 - 1));
const ARRIVE = (i: number) => [1500 + i * 110, 2150 + i * 110];
const SPIN = LEN.map((L, i) => {
  const from = START[i] + 70 * DEG, to = REST_AT[i] + L * (1 - SHARE / 2);
  return ((((to - from) % TAU) + TAU) % TAU) + TAU; // one to two full turns, ending on the reed's line
});

function point(r: Ring, th: number) {
  const c = Math.cos(th), s = Math.sin(th), cp = Math.cos(r.phi || 0), sp = Math.sin(r.phi || 0);
  const x = r.rx * c, y = r.ry * s;
  return [r.cx + x * cp - y * sp, r.cy + x * sp + y * cp];
}
// An arc from angle a to b, cut where it passes behind the bowl. The lower half (sin > 0) is in front.
function arcs(r: Ring, a: number, b: number) {
  let front = "", back = "";
  if (!(b - a > 1e-4) || r.rx < 0.5) return { front, back };
  let x = a;
  while (x < b - 1e-6) {
    const next = Math.min(b, (Math.floor(x / Math.PI + 1e-9) + 1) * Math.PI);
    const p = point(r, x), q = point(r, next);
    const seg = `M${p[0].toFixed(2)} ${p[1].toFixed(2)}A${r.rx.toFixed(2)} ${r.ry.toFixed(2)} ${((r.phi || 0) / DEG).toFixed(2)} 0 1 ${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
    if (Math.sin((x + next) / 2) > 0) front += seg; else back += seg;
    x = next;
  }
  return { front, back };
}
const lerpRing = (a: Ring, b: Ring, u: number): Ring => ({ cx: mix(a.cx, b.cx, u), cy: mix(a.cy, b.cy, u), rx: mix(a.rx, b.rx, u), ry: mix(a.ry, b.ry, u), phi: mix(a.phi || 0, b.phi || 0, u) });

function el(tag: string, attrs: Record<string, string | number>, parent?: Element) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.appendChild(e);
  return e as SVGElement;
}

/** Builds the animated layers inside `host` (a <g> in a 0 0 100 100 viewBox) and returns a frame renderer. */
export function mountMark(host: SVGGElement, id: string, weight = 1) {
  const defs = el("defs", {}, host);
  const mask = (name: string, d: string, w: number) => {
    const m = el("mask", { id: `${id}-${name}`, maskUnits: "userSpaceOnUse", x: -40, y: -40, width: 180, height: 180 }, defs);
    return el("path", { d, fill: "none", stroke: "white", "stroke-width": w, pathLength: 1, "stroke-dasharray": "1 1" }, m);
  };
  // Rim and base are laid in right to left, the way the strands travel round the front of the bowl.
  const rimLay = mask("rim", "M103 36Q38 70 -1 13", 30);
  const baseLay = mask("base", "M97 52Q45 95 3 39", 32);
  const feed = mask("feed", "M75 -9Q96 31 72 57Q48 86 4 77", 32);
  const under = el("mask", { id: `${id}-under`, maskUnits: "userSpaceOnUse", x: -20, y: -20, width: 140, height: 140 }, defs);
  el("rect", { x: -20, y: -20, width: 140, height: 140, fill: "white" }, under);
  el("path", { d: RIM_D, fill: "black", stroke: "black", "stroke-width": 6 }, under);

  const back = el("g", { fill: "none", "stroke-linecap": "round" }, host);
  const markG = el("g", { fill: "var(--ink)" }, host);
  const basePath = el("path", { d: BASE_D }, el("g", { mask: `url(#${id}-base)` }, markG));
  el("path", { d: REED_D, fill: "var(--mark-accent)", stroke: "var(--bg)", "stroke-width": 6, "paint-order": "stroke" },
    el("g", { mask: `url(#${id}-under)` }, el("g", { mask: `url(#${id}-feed)` }, markG)));
  el("path", { d: RIM_D }, el("g", { mask: `url(#${id}-rim)` }, markG));
  const front = el("g", { fill: "none", "stroke-linecap": "round" }, host);

  const rings = BOWL.map(() => ({
    inkB: el("path", { stroke: "var(--ink)", "stroke-width": 2 * weight }, back),
    accB: el("path", { stroke: "var(--mark-accent)", "stroke-width": 2 * weight }, back),
    under: el("path", { stroke: "var(--bg)", "stroke-width": 6.4 * weight }, front),
    inkF: el("path", { stroke: "var(--ink)", "stroke-width": 3.4 * weight }, front),
    accF: el("path", { stroke: "var(--mark-accent)", "stroke-width": 3.4 * weight }, front),
  }));
  type G = (typeof rings)[number];

  function drawRing(g: G, inkRing: Ring, ink: number[], inkAlpha: number, accRing: Ring, acc: number[], accAlpha: number, straight = 0, i = 0) {
    const a = inkAlpha > 0.001 ? arcs(inkRing, ink[0], ink[1]) : { front: "", back: "" };
    let b = accAlpha > 0.001 ? arcs(accRing, acc[0], acc[1]) : { front: "", back: "" };
    if (straight > 0 && accAlpha > 0.001) {
      // Blend the share's arc into a short dash along the reed, point by point.
      const pts: string[] = [];
      for (let k = 0; k <= 10; k++) {
        const p = point(accRing, mix(acc[0], acc[1], k / 10));
        const q = reedPoint(DASH_AT[i] + (k / 10 - 0.5) * 0.075);
        pts.push(mix(p[0], q[0], straight).toFixed(2) + " " + mix(p[1], q[1], straight).toFixed(2));
      }
      b = { front: "M" + pts.join("L"), back: "" };
    }
    g.accF.setAttribute("stroke-width", String(mix(3.4, 4.6, straight) * weight));
    g.inkB.setAttribute("d", a.back); g.inkF.setAttribute("d", a.front);
    g.accB.setAttribute("d", b.back); g.accF.setAttribute("d", b.front);
    g.under.setAttribute("d", a.front + b.front);
    g.inkB.style.opacity = String(0.3 * inkAlpha); g.inkF.style.opacity = String(inkAlpha);
    g.accB.style.opacity = String(0.45 * accAlpha); g.accF.style.opacity = String(accAlpha);
    g.under.style.opacity = String(Math.max(inkAlpha, accAlpha) * (1 - straight));
  }

  /** Draws the frame at time t (ms), for t from ONCE_FROM onward. */
  return function render(t: number) {
    rimLay.setAttribute("stroke-dashoffset", String(1 - out(span(t, 3950, 4450))));
    baseLay.setAttribute("stroke-dashoffset", String(1 - out(span(t, 4050, 4550))));
    // Thread: the reed passes under the rim and over the base, which takes up the tension and lets go.
    const u = span(t, 4400, 5100);
    const thread = smooth(span(u, 0.1, 0.81));
    feed.setAttribute("stroke-dashoffset", String(1 - thread));
    const tension = smooth(span(u, 0, 0.15)) - smooth(span(u, 0.25, 0.62));
    const pull = smooth(span(u, 0.52, 0.72)) - smooth(span(u, 0.72, 0.94));
    basePath.setAttribute("transform", `rotate(${3 * tension - 4 * pull} 12 50)`);

    const wind = inOut(span(t, 2300, 3700));
    const snug = inOut(span(t, 3700, 4250));
    BOWL.forEach((bowl, i) => {
      const [a0, a1] = ARRIVE(i);
      const arrive = out(span(t, a0, a1));
      if (arrive <= 0) { drawRing(rings[i], bowl, [0, 0], 0, bowl, [0, 0], 0); return; }
      // Strands come in from outside the bowl, wide and late, and settle onto their ring.
      const grow = mix(1.45, 1, arrive);
      const tilt = 1 + 0.35 * Math.sin(Math.PI * wind); // the bowl tips toward you while it winds
      const ring: Ring = { cx: bowl.cx, cy: 50 + (bowl.cy - 50) * grow, rx: bowl.rx * grow, ry: bowl.ry * grow * tilt };
      const L = LEN[i] * arrive;
      const head = START[i] + 70 * DEG * arrive + SPIN[i] * wind;
      const tail = head - L;
      const split = tail + L * SHARE;
      // Tighten: the kept part of each strand pulls onto the rim or the base; the invested share stays where it stopped.
      const turn = TAU * Math.round((head - 185 * DEG) / TAU);
      const inkRing = lerpRing(ring, FIT[i], snug);
      const ink = [mix(split, -5 * DEG + turn, snug), mix(head, 185 * DEG + turn, snug)];
      const inkAlpha = Math.min(1, arrive * 3) * (1 - smooth(span(t, i < 2 ? 4150 : 4250, i < 2 ? 4400 : 4500)));
      const accAlpha = Math.min(1, arrive * 3) * (1 - smooth(span(thread, FEED_AT[i], FEED_AT[i] + 0.1)));
      drawRing(rings[i], inkRing, ink, inkAlpha, ring, [tail, split], accAlpha, snug, i);
    });
  };
}

/** Where each wordmark letter sits at time t: rising in, one after another, from 5100 ms. */
export function letterAt(t: number, j: number) {
  const r = out(span(t, 5100 + 80 * j, 5520 + 80 * j));
  return { dy: 14 * (1 - r), opacity: r };
}
