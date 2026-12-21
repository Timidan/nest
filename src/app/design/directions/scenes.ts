// Two more things to do with the liquid from block.ts and liquid.ts: try to get it past the rule (createGuard), and the
// indexes as mixes that come apart into their stocks (createMixes). Same block, same floor, same view.
import { BLOCK, clamp, COS, css, cutBlock, DEEP, FLAT, figure, HUES, loop, middle, mix, money, move, painter, rgb, RISE, S, shatter, SIN, slideFor, smooth, type Pt, type Spot } from "./block";
import { createLiquid, type Drop, type Pour } from "./liquid";

const VIEW: [number, number, number, number] = [COS, SIN, FLAT, RISE];
const part = (t: string) => rgb(HUES[t] ?? "#04a668").map((c) => c / 255) as [number, number, number];
const NONE: [number, number] = [0, 0];
type Room = { t: number; r: number; b: number; l: number };

/** What someone might try, where the liquid for it comes from (one of the stocks held, or the balance itself), what it
 * would be if it got through, and what the floor says out there. */
export type Attempt = { key: string; stock?: string; as: string; size: number; there: string[] };
export type Guard = { pay: number; share: number; stocks: { t: string; name: string }[]; on: boolean };

const WALL = 104, OUT: Pt = [122, 26]; // the rule's edge, and the place beyond it
/**
 * The guard. The payment lies cut in its mould with its stocks in front, inside the rule. An attempt throws some of it at
 * the place outside: it flattens on a wall that only shows where it is touched, and runs back. Switched off, the cut
 * closes and the whole payment stays.
 */
export function createGuard(canvas: HTMLCanvasElement, pool: HTMLCanvasElement | null) {
  const p = painter(canvas), { ctx, cam } = p, liquid = pool ? createLiquid(pool) : null;
  let now: Guard = { pay: 400, share: 0.2, stocks: [], on: true }, still = false, share = 0.2, tries: Attempt | null = null, at = 9, shown = 0, line = 5.6;
  const SIDE = 26, home = (i: number): Pt => [i * (SIDE + 7), S + 20];
  const HIT = 0.5, FREE = 0.86, BACK = 1.6; // seconds: it meets the wall, lets go of it, and is home
  let onHit = () => {};

  let poured: Pour | null = null;
  function draw(dt = 0, full = false, moved = true) {
    if (!moved && poured && liquid?.ready()) return liquid.frame({ ...poured, time: turn.time() }, dt, full);
    const ink = p.ink(), T = tries, stocks = now.stocks.slice(0, 3);
    p.clear();
    const cut = cutBlock(slideFor(Math.max(0.0012, share)));
    p.flat(BLOCK, css(ink["art-kept"])); if (share > 0.002) p.flat(cut.corner, css(ink["art-inv"]));
    stocks.forEach((_, i) => p.flat(move(BLOCK, ...home(i), SIDE / S), css(ink["seg-track"])));
    // outside: the place it wants, drawn only as an outline because nothing ever arrives there
    ctx.save(); ctx.globalAlpha = shown; p.trace(move(BLOCK, ...OUT, 44 / S), 0); ctx.setLineDash([6, 6]); ctx.lineWidth = 1.5; ctx.strokeStyle = css(ink.ink2); ctx.stroke(); ctx.restore();
    if (T) {
      if (T.as !== "USDC" || T.key === "wallet") { if (T.key !== "wallet") p.logo(T.as, OUT[0] + 22, OUT[1] + 22, 0, 11, 0.45 * shown, false); }
      T.there.forEach((text, i) => p.lie(OUT[0] + 0.6, OUT[1] + 44 + line * 1.25 * (i + 1), 0, () => p.write(text, line * (i ? 0.92 : 1), css(ink[i ? "ink2" : "ink"], shown), i ? 600 : 700)));
    }
    // the wall: a line on the floor, and a sheet that lights where it is struck
    const since = at - HIT, glow = T && since > 0 ? Math.max(0, 1 - since / 1.1) : 0;
    const edge = [p.at(WALL, -14), p.at(WALL, S + 58)]; ctx.save(); ctx.beginPath(); ctx.moveTo(...edge[0]); ctx.lineTo(...edge[1]); ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.strokeStyle = css(ink[glow > 0 ? "loss" : "line2"], 1); ctx.stroke(); ctx.restore();
    const from: Pt = T?.stock ? (() => { const h = home(Math.max(0, stocks.findIndex((s) => s.t === T.stock))); return [h[0] + SIDE / 2, h[1] + SIDE / 2]; })() : [62, 52];
    const y = mix(from[1], OUT[1] + 22, 0.62), high = 22;
    if (glow > 0) {
      const sheet: Spot[] = [[WALL, -14, 0], [WALL, S + 58, 0], [WALL, S + 58, 64], [WALL, -14, 64]];
      ctx.save(); ctx.beginPath(); sheet.forEach((c, i) => { const q = p.at(...c); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); }); ctx.closePath(); ctx.fillStyle = css(ink.loss, 0.10 * glow); ctx.fill(); ctx.clip();
      for (let r = 0; r < 4; r++) { // rings, in the wall's own plane
        const wide = since * 92 - r * 11; if (wide <= 0) continue; ctx.beginPath();
        for (let i = 0; i <= 44; i++) { const a = (i / 44) * Math.PI * 2, q = p.at(WALL, y + Math.cos(a) * wide, high + 8 + Math.sin(a) * wide); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); }
        ctx.lineWidth = 2.4 - r * 0.4; ctx.strokeStyle = css(ink.loss, glow * (0.8 - r * 0.17)); ctx.stroke();
      }
      ctx.restore();
    }
    const kept = Math.round(now.pay * (1 - share) * 100) / 100, face = figure(p, money(Math.abs(share - (now.on ? now.share : 0)) < 0.002 ? kept : Math.round(kept)), share > 0.002 ? cut.corner : []);
    if (!liquid?.ready()) { p.shade(cut.kept, 0); p.solid(cut.kept, 0, DEEP, ink.hero); face.solid(DEEP); stocks.forEach((s, i) => { const tile = move(BLOCK, ...home(i), SIDE / S); p.shade(tile, 0); p.solid(tile, 0, DEEP, rgb(HUES[s.t] ?? "#04a668")); p.logo(s.t, home(i)[0] + SIDE / 2, home(i)[1] + SIDE / 2, DEEP, SIDE * 0.28); }); return; }

    const drops: Drop[] = stocks.map((s, i) => { const h = home(i); return { key: s.t, x: h[0] + SIDE / 2, y: h[1] + SIDE / 2, z: 0, side: SIDE, from: NONE, band: [-1e3, 1e3], logoAt: NONE, reach: SIDE * 0.28, bound: SIDE * 0.72 + 12, tile: 1, ball: 0, merge: 0, hue: part(s.t), logo: s.t }; });
    let wall: [number, number, number, number] = [1, 0, WALL, 0];
    if (T && at < BACK) {
      const out = clamp(at / HIT, 0, 1), held = clamp((at - HIT) / (FREE - HIT), 0, 1), back = clamp((at - FREE) / (BACK - FREE), 0, 1), r = Math.cbrt((T.size * T.size * DEEP * 3) / (4 * Math.PI));
      const meet = WALL - r * 0.42, e = out < 1 ? out : 1 - smooth(back); // flung there, pressed, then it runs home
      const x = mix(from[0], meet, out < 1 ? 1 - (1 - out) ** 1.6 : e), v = mix(from[1], y, e), z = out < 1 ? mix(0, high, out) + 4 * out * (1 - out) * 26 : back > 0 ? high * (1 - back) + 4 * back * (1 - back) * 12 - 3 : high - held * 3;
      const own = T.stock ? drops.find((d) => d.key === T.stock) : null, turned = T.stock ? 1 : smooth((out - 0.15) / 0.5) * (1 - smooth(back * 1.6)); // the balance takes the colour of what it is trying to be
      const flat = T.stock ? smooth((at < HIT ? 0 : back - 0.55) / 0.45) * (at < HIT ? 0 : 1) : 0;
      const base = part(T.as), blue: [number, number, number] = [0, 0, 1];
      const leap: Drop = { key: own ? own.key : "leap", x, y: v, z: Math.max(0, z), side: T.size, from: NONE, band: [-1e3, 1e3], logoAt: NONE, reach: T.size * 0.27, bound: T.size * 0.9 + 16, tile: 1, ball: own ? 0.96 * (at < HIT ? smooth(out * 5) : 1 - flat) : 0.96, merge: 0, hue: [0, 1, 2].map((i) => mix(blue[i], base[i], turned)) as [number, number, number], logo: turned > 0.5 && T.as !== "USDC" ? T.as : "" };
      if (own) Object.assign(own, leap); else if (out > 0.02 && back < 0.98) drops.push({ ...leap, side: T.size * Math.min(1, out * 4, (1 - back) * 3 + 0.05) });
      wall = [1, 0, WALL, 1];
    }
    poured = {
      cam, view: VIEW, time: turn.time(), dark: ink.bg[0] < 60, still, main: { key: "main", x: 0, y: 0, z: 0, air: 0 }, slide: slideFor(Math.max(0.0012, share)),
      ends: [0, 1], run: 1, away: share > 0.002 ? 1 : 0, broke: 1, off: [0, 0, 0], drops, beads: [], grip: [0, 0, 0, 0], wall, face: { key: face.key, alpha: 1, draw: face.draw },
    };
    liquid.frame(poured, dt, full);
  }
  const turn = loop(canvas, liquid, () => still, (dt) => {
    let busy = false; const near = (a: number, b: number, k: number, eps: number) => { if (still || Math.abs(b - a) < eps) return b; busy = true; return a + (b - a) * (1 - Math.exp(-dt * k)); };
    share = near(share, now.on ? now.share : 0, 5, 0.0008); shown = near(shown, tries && (still || at < 2.1) ? 1 : 0, 9, 0.01);
    if (tries && at < 2.2) { const was = at; at = still ? 2.2 : at + dt; busy = true; if ((was < HIT && at >= HIT)) onHit(); }
    return busy;
  }, draw);
  p.heard(turn.wake); liquid?.heard(turn.wake);
  return {
    set(next: Guard) { const flip = next.on !== now.on; now = next; if (flip && liquid && !still) liquid.ring(60, 30, 1.6, turn.time()); if (still) share = next.on ? next.share : 0; turn.wake(); },
    options(o: { still: boolean; hit: () => void }) { still = o.still; onHit = o.hit; turn.wake(); },
    /** Throws it. */
    attempt(a: Attempt) { tries = a; at = 0; if (still) onHit(); turn.wake(); },
    fit(room: Room) { p.fit(); const { w, h } = p.size(); liquid?.fit(w, h); line = w < 500 ? 8.4 : 5.8; Object.assign(cam, p.frame([[0, 0, DEEP], [0, S + 20 + SIDE, 0], [WALL, S + 58, 0], [OUT[0] + 58, OUT[1] + 44 + line * 3, 0], [OUT[0] + 44, OUT[1], 0], [WALL, -14, 40]], room)); draw(); turn.wake(); },
    touch(x: number, y: number, press = false) { if (liquid && !still) turn.touch(p.under(x, y, DEEP), press); },
    stop() { turn.stop(); liquid?.stop(); },
  };
}

export type Mix = { id: string; members: { t: string; name: string; share: number }[] };
/** The mixes, side by side: each a whole block of its stocks' dyes run together, that comes apart into a tile for each
 * stock while it is `open`, and closes again after. */
export function createMixes(canvas: HTMLCanvasElement, pool: HTMLCanvasElement | null) {
  const p = painter(canvas), { cam } = p, liquid = pool ? createLiquid(pool) : null;
  type Group = Mix & { x: number; y: number; open: number; bands: Pt[]; mids: Pt[]; wides: number[]; side: number; tiles: Pt[] };
  let groups: Group[] = [], open: string | null = null, still = false, line = 5.6;
  const deal = (m: Mix): Group => {
    const { bits, bands } = shatter(BLOCK, m.members.map((x) => x.share)), n = m.members.length, per = n <= 4 ? 2 : 3, side = n <= 4 ? Math.min(46, S / Math.sqrt(n)) : 33, gap = n <= 4 ? 15 : 9, rows = Math.ceil(n / per), deep = side + 28;
    const tiles = m.members.map((_, i): Pt => { const row = Math.floor(i / per), here = Math.min(per, n - row * per); return [S / 2 - (here * side + (here - 1) * gap) / 2 + (i % per) * (side + gap), S / 2 - (rows * deep - 11) / 2 + row * deep]; });
    const mids = bits.map(middle);
    return { ...m, x: 0, y: 0, open: 0, bands, mids, wides: bits.map((b, i) => Math.max(...b.map((q) => Math.hypot(q[0] - mids[i][0], q[1] - mids[i][1])))), side, tiles };
  };
  let poured: Pour | null = null;
  function draw(dt = 0, full = false, moved = true) {
    if (!moved && poured && liquid?.ready()) return liquid.frame({ ...poured, time: turn.time() }, dt, full);
    const ink = p.ink(), drops: Drop[] = [];
    p.clear();
    for (const g of groups) {
      p.flat(move(BLOCK, g.x, g.y), css(ink["seg-track"], 1 - smooth(g.open * 2)));
      g.members.forEach((m, i) => {
        const n = g.members.length, go = clamp((g.open - (0.3 * i) / n) / 0.7, 0, 1), e = smooth(go), [tx, ty] = g.tiles[i], mid = g.mids[i];
        if (e > 0) p.flat(move(BLOCK, g.x + tx, g.y + ty, g.side / S), css(ink["seg-track"], smooth(e * 1.6)));
        const a = clamp((go - 0.86) / 0.14, 0, 1);
        if (a > 0) { p.lie(g.x + tx + 0.6, g.y + ty + g.side + line * 1.2, 0, () => p.write(m.name, line, css(ink.ink, a), 700)); p.lie(g.x + tx + 0.6, g.y + ty + g.side + line * 2.3, 0, () => p.write(`${+m.share.toFixed(1)}%`, line, css(ink.ink2, a), 600)); }
        drops.push({
          key: g.id + m.t, x: g.x + mix(mid[0], tx + g.side / 2, e), y: g.y + mix(mid[1], ty + g.side / 2, e), z: 4 * go * (1 - go) * 24, side: g.side, from: mid, band: g.bands[i] as [number, number], logoAt: NONE, reach: g.side * 0.27,
          bound: go < 0.3 ? 84 : Math.max(go < 1 ? g.wides[i] : 0, g.side * 0.72) + 12, tile: smooth((go - 0.1) / 0.6), ball: go > 0 && go < 1 ? 0.85 * Math.sin(Math.PI * go) : 0, merge: 1 - smooth(go / 0.28) // each stock's dye fills the whole mix, then draws in to its own part before it leaves
         , hue: part(m.t), logo: go > 0.12 ? m.t : "",
        });
      });
    }
    if (!liquid?.ready()) { for (const d of drops) { const g = groups.find((x) => d.key.startsWith(x.id))!, t = d.key.slice(g.id.length), shape = move(BLOCK, d.x - d.side / 2, d.y - d.side / 2, d.side / S); p.shade(shape, d.z); p.solid(shape, d.z, DEEP, rgb(HUES[t] ?? "#04a668")); p.logo(t, d.x, d.y, d.z + DEEP, d.reach); } return; }
    const each = p.size().w / Math.max(1, groups.length);
    poured = { cam, view: VIEW, time: turn.time(), dark: ink.bg[0] < 60, still, main: null, parts: groups.map((g, i) => ({ count: g.members.length, left: each * (i - 0.05), right: each * (i + 1) })), slide: 400, ends: [0, 1], run: 0, away: 0, broke: 1, off: [0, 0, 0], drops, beads: [], grip: [0, 0, 0, 0], wall: [1, 0, 0, 0], face: { key: "", alpha: 0, draw: () => {} } };
    liquid.frame(poured, dt, full);
  }
  const turn = loop(canvas, liquid, () => still, (dt) => {
    let busy = false;
    for (const g of groups) { const want = g.id === open || !liquid ? 1 : 0; if (g.open === want) continue; busy = true; g.open = still ? want : clamp(g.open + Math.sign(want - g.open) * dt * 1.25, 0, 1); }
    return busy;
  }, draw);
  p.heard(turn.wake); liquid?.heard(turn.wake);
  return {
    set(mixes: Mix[]) { groups = mixes.map(deal); },
    options(o: { still: boolean }) { still = o.still; turn.wake(); },
    open(id: string | null) { open = id; turn.wake(); },
    fit(room: Room) {
      p.fit(); const { w, h } = p.size(); liquid?.fit(w, h); line = w < 500 ? 7.4 : 6.2;
      const each = w / Math.max(1, groups.length), far: Spot[] = [[-14, -14, DEEP], [S + 14, -14, DEEP], [S + 14, S + 24, 0], [-14, S + 24, 0]];
      const one = p.frame(far, { t: room.t, b: room.b, l: room.l, r: w - each + room.r }), k = one.k; // sized to a column, then dealt out across the screen on one level
      groups.forEach((g, i) => { g.x = ((each * i) / k) * COS; g.y = ((each * i) / k) * SIN; });
      Object.assign(cam, one); draw(); turn.wake();
    },
    /** Which mix a point of the canvas is over. */
    over(x: number) { const { w } = p.size(); return groups[Math.floor((x / Math.max(1, w)) * groups.length)]?.id ?? null; },
    touch(x: number, y: number, press = false) { if (liquid && !still) turn.touch(p.under(x, y, DEEP), press); },
    stop() { turn.stop(); liquid?.stop(); },
  };
}
