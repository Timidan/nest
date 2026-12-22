// The payment as a liquid. block.ts says where everything is; this draws it as one fluid in a single WebGL2 pass, with no
// library: each body is a distance field, bodies that come close run together and pull apart in strings, and the colour is
// dye that keeps moving inside. Figures and logos are floated in it as textures, so they bend with the surface.
// Units, outlines and view are block.ts's own. Without WebGL2 `createLiquid` gives null and the solid drawing stays.

export type Body = { key: string; x: number; y: number; z: number };
/** One stock's liquid: its place, the band of the corner it comes from, and how far it has gone from that to a tile. */
export type Drop = Body & { side: number; from: [number, number]; band: [number, number]; logoAt: [number, number]; reach: number; bound: number; tile: number; ball: number;
  merge: number; // 1: run together with its neighbours, its dye among theirs and no logo to be seen
  hue: [number, number, number]; logo: string };
export type Pour = {
  cam: { k: number; x: number; y: number }; view: [number, number, number, number]; time: number; dark: boolean; still: boolean;
  main: (Body & { air: number }) | null; // air: 0 lying in its mould, 1 a drop
  slide: number; ends: [number, number]; run: number; away: number; broke: number; off: [number, number, number];
  drops: Drop[]; parts?: { count: number; left: number; right: number }[]; // drawn apart: so many of the drops at a time, each between two places across the canvas
  beads: [number, number, number, number][];
  wall?: [number, number, number, number]; // an upright wall the drops flatten on: which way it faces, how far along, and whether it is there
  grip: [number, number, number, number];
  face: { key: string; alpha: number; draw: (ctx: CanvasRenderingContext2D) => void };
};
const MOST = 12, BEADS = 8, RINGS = 6, FACE = 768, CELL = 160, LOGOS = ["NVDA", "GOOGL", "AMZN", "META", "SPCX", "ANT", "SNDK", "MSTR", "AAPL", "TSLA", "MSFT", "USDC"];

const FRAG = `#version 300 es
precision highp float;
precision highp int;
#define MOST ${MOST}
#define BEADS ${BEADS}
#define RINGS ${RINGS}
uniform vec2 uRes; uniform float uPx, uTime, uDark, uSlide, uRun, uAway, uBroke, uFaceA;
uniform vec3 uCam, uOff, uMain; uniform vec4 uView, uMainD, uGrip, uWall; uniform vec2 uMainE; uniform vec2 uEnds;
uniform int uN, uBeadN, uSame; uniform float uSeed; // uSame: drops run together into one shape with the first of them, one bit each: only that first is measured
uniform vec4 uA[MOST], uB[MOST], uC[MOST], uD[MOST], uE[MOST], uHue[MOST];
uniform vec4 uBead[BEADS], uRing[RINGS];
uniform sampler2D uFace, uLogos;
out vec4 frag;

const float H = 15., C = 61., T = 32.105, B = 28.895, ROUND = 6.6, TIE = 7.;
const vec3 BLUE = vec3(0., 0., 1.), GREEN = vec3(.016, .65, .41);
const vec2 CAST = vec2(.34, .30); // how far a shadow slides for each unit of height: the light is high, on the left
int near_; // the bodies this pixel's ray can meet, one bit each

float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float block(vec2 p) { vec2 q = p - 42.; float r = q.x > 0. && q.y > 0. ? 24. : 8.; vec2 a = abs(q) - 42. + r; return min(smax(a.x, a.y, 26.), 0.) + length(max(a, 0.)) - r; } // smooth across its middle, so nothing it shapes has a crease
/** Distance to the mark's cut, positive on the corner's side. */
float cut(vec2 p) {
  p += vec2(uSlide, -uSlide);
  float e = 1e4, x;
  if (p.y < 0.) e = abs(p.x - B);
  if (p.x <= C && p.y >= 0.) e = min(e, abs(length(p - vec2(C, 0.)) - T));
  if (p.x >= C && p.y <= C) e = min(e, abs(length(p - vec2(C, C)) - B));
  if (p.y > C) e = min(e, abs(p.x - C - B));
  x = p.y <= 0. ? B : p.y <= T ? C - sqrt(max(0., T * T - p.y * p.y)) : p.y <= C ? C + sqrt(max(0., B * B - (C - p.y) * (C - p.y))) : C + B;
  return p.x > x ? e : -e;
}
/** An outline given its thickness: rounded at the rim, a little proud in the middle, as a liquid lies. */
float slab(float d, float z, float r, float tall) { float h = tall + 2.6 * smoothstep(0., 26., -d); vec2 q = vec2(d + r, abs(z - h * .5) - h * .5 + r); return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r; }
/** Into a body's own space: undo its lean and its stretch, so it can be measured at rest. */
vec3 rest(vec3 p, vec3 at, float s, vec2 lean) { float h = p.z - at.z; p.xy -= lean * clamp(h / H, -.5, 2.); float w = sqrt(s); return vec3((p.xy - at.xy) * w, h / s); }
/** The outline never quite holds still: a slow swell at rest, and a shudder while it is shaken. */
float quake(vec3 p, float amp) { return .42 * sin(p.x * .085 + uTime * .9) * sin(p.y * .078 - uTime * .7) + .22 * sin((p.x + p.y) * .13 - uTime * 1.3) + amp * (sin(p.x * .17 + uTime * 6.1) * sin(p.y * .15 - uTime * 5.3) + .55 * sin((p.x - p.y) * .12 + p.z * .2 - uTime * 7.7)); }
float opened(vec2 p) { return smoothstep(0., 1., (uRun * 1.32 - (p.x + p.y - uEnds.x) / max(1., uEnds.y - uEnds.x)) / .32); }

vec3 inMain(vec3 p) { vec3 q = rest(p, vec3(uMain.xy + 42., uMain.z), uMainD.y, uMainE.xy); q.xy += 42.; return q; }
float keptPart(vec3 q) {
  float b = block(q.xy);
  if (uRun <= 0.) return slab(b, q.z, ROUND, H);
  float c = cut(q.xy), o = opened(q.xy), g = mix(2.1 * o, .9, uAway), k = slab(smax(b, c + g, 4.), q.z, ROUND, H);
  if (uAway > 0.) return k;
  return mix(slab(b, q.z, ROUND, H), smin(k, slab(smax(b, g - c, 4.), q.z, ROUND, H), 4.5), o);
}
float dMain(vec3 p) {
  vec3 q = inMain(p); float d = uMainD.x < 1. ? keptPart(q) : 0.;
  if (uMainD.x > 0.) d = mix(d, length(q - vec3(42., 42., 29.3)) - 29.3, uMainD.x);
  return (d + quake(q, uMainD.z)) * min(uMainD.y, 1. / sqrt(uMainD.y));
}
float dCorner(vec3 p) { vec3 q = p - vec3(uMain.xy, uMain.z) - uOff; float g = mix(2.1, .9, uAway); return slab(smax(block(q.xy), g - cut(q.xy), 4.), q.z, ROUND, H) + quake(q, uMainD.z * .6); }
vec3 inDrop(int i, vec3 p) { return rest(p, uA[i].xyz, uC[i].z, uD[i].xy); }
float dDrop(int i, vec3 p) {
  vec4 b = uB[i], c = uC[i]; vec3 q = inDrop(i, p); float side = uA[i].w, d = 0.;
  if (c.x < 1.) { vec2 o = q.xy + b.xy; float w = o.x + o.y; d = slab(smax(smax(block(o), .9 - cut(o), 4.), max(b.z - w, w - b.w) * .7071 + mix(.9, -90., uE[i].w), 3.), q.z, ROUND, H); }
  if (c.x > 0.) { float k = side / 84.; d = mix(d, slab(block(q.xy / k + 42.) * k, q.z, min(ROUND, side * .24), H), c.x); }
  if (c.y > 0.) d = mix(d, length(q - vec3(0., 0., c.w)) - c.w, c.y);
  float whole = uE[i].w; d = (d + quake(vec3(q.xy + b.xy * whole, q.z) + float(i) * 7. * (1. - whole), uD[i].z) * (1. - .55 * whole)) * min(c.z, 1. / sqrt(c.z));
  return uWall.w > 0. ? smax(d, dot(p.xy, uWall.xy) - uWall.z, 2.4) : d;
}
vec3 inGrip(vec3 p) { vec3 q = p - vec3(uGrip.xy, H + 2.2); float c = cos(uGrip.z), s = sin(uGrip.z); q.xy = vec2(q.x * c + q.y * s, q.y * c - q.x * s); q.x -= clamp(q.x, -5.6, 5.6); return q; }
float dGrip(vec3 p) { vec3 q = inGrip(p); return (length(q * vec3(1., 1., 1.5)) - 2.9 * uGrip.w) * .66; }

// Every use of a body is written out again by the graphics driver, and it is these copies that take it long to prepare:
// so the bodies are walked in one place here.
float map(vec3 p) {
  float d = 1e3, u = 1e3, tie = uBroke < 1. ? 2.5 : TIE;
  if ((near_ & 1) != 0) d = dMain(p);
  bool part = uAway > 0. && uBroke < 1. && (near_ & 1) != 0;
  if (uBroke > 0.) for (int i = 0; i < uN; i++) if (part || (uBroke >= 1. && (near_ & ~(uSame << 1) & (2 << i)) != 0)) u = smin(u, dDrop(i, p) - (uE[i].w >= 1. ? uE[i].x : 0.), tie);
  if (part) { float c = dCorner(p); u = uBroke > 0. ? mix(c, u, smoothstep(0., 1., uBroke)) : c; }
  d = smin(d, u, TIE);
  if (!part) for (int i = 0; i < uBeadN; i++) d = smin(d, length(p - uBead[i].xyz) - uBead[i].w, 5.);
  return d;
}

/** Slow currents: a sheet folded over itself again and again. */
float flow(vec2 p, float t) { p *= .042; for (int i = 0; i < 4; i++) { float n = float(i); p += .62 * vec2(sin(p.y * 1.7 + t * .42 + n * 1.3), cos(p.x * 1.6 - t * .36 + n * 2.1)); p *= 1.16; } return .5 + .5 * sin(p.x * 1.2 + p.y * 1.5); }
float dye(float grain, float k) { return smoothstep(grain * .72, grain * .72 + .28, k); }
vec3 blues(vec2 p) {
  float f = flow(p * .62, uTime), g = flow(p.yx * .7 + 31., uTime * 1.2), h = flow(p * .5 - 57., uTime * .9);
  vec3 c = mix(BLUE, vec3(.02, .0, .50), smoothstep(.25, 1., f) * .85);
  c = mix(c, vec3(.06, .36, 1.), smoothstep(.35, 1., g * (.55 + .45 * h)) * .95);
  return mix(c, vec3(.05, .74, 1.), smoothstep(.45, 1., h * g) * .75);
}
vec3 inks(vec3 c, vec2 p, float seed) {
  float f = flow(p * 1.15 + seed * 17., uTime), g = flow(p.yx * 1.3 + seed * 29., uTime * 1.3);
  float dim = 1. - smoothstep(.16, .34, max(c.r, max(c.g, c.b))); // a black liquid moves in greys, as oil does
  vec3 cool = mix(clamp(c * vec3(.35, .95, 1.05) + vec3(0., .10, .34), 0., 1.), vec3(.17, .21, .33), dim), warm = mix(clamp(c * vec3(1.2, 1.2, .7) + vec3(.30, .20, 0.), 0., 1.), vec3(.33, .30, .37), dim);
  c = mix(c, c * .5, smoothstep(.35, 1., f) * .7);
  c = mix(c, cool, smoothstep(.35, 1., g) * .9);
  return mix(c, warm, smoothstep(.4, 1., (1. - f) * (1. - g * .5)) * .9);
}
/** The height of the small waves on top, whose slope is what the light and the logos see. */
float waves(vec2 p) {
  float h = .20 * sin(dot(p, vec2(.115, .07)) + uTime * 1.15) + .16 * sin(dot(p, vec2(-.06, .14)) - uTime * .95) + .10 * sin(dot(p, vec2(.2, -.12)) + uTime * 1.7);
  for (int i = 0; i < RINGS; i++) { vec4 r = uRing[i]; if (r.w <= 0.) continue; float d = length(p - r.xy), a = d - r.z * 62.; h += r.w * exp(-r.z * 1.9) * exp(-a * a * .006) * sin(a * .42); }
  return h;
}
float panel(vec3 r, vec3 d, vec3 x, vec2 s) { vec3 y = normalize(cross(d, x)); float f = dot(r, d); if (f <= 0.) return 0.; vec2 q = abs(vec2(dot(r, cross(y, d)), dot(r, y)) / f) - s; return 1. - smoothstep(-.03, .07, max(q.x, q.y)); }

vec3 paint(vec3 p, inout vec3 n, vec3 v) {
  vec3 col = vec3(0.); float sum = 1e-5, up = smoothstep(.55, .95, n.z);
  vec2 e = vec2(.5, 0.), slope = vec2(waves(p.xy + e.xy) - waves(p.xy - e.xy), waves(p.xy + e.yx) - waves(p.xy - e.yx));
  n = normalize(vec3(n.xy - slope * up, n.z));
  vec2 bend = n.xy * 5.5; // what lies inside is seen through the surface
  if ((near_ & 1) != 0) {
    float w = exp(-max(dMain(p), 0.) * 1.3); vec3 q = inMain(p); vec3 c = blues(q.xy + bend * 1.6);
    if (uFaceA > 0.) { vec2 at = (q.xy + bend * .55) / 84.; vec4 t = texture(uFace, at); float on = uFaceA * smoothstep(.3, .8, n.z); c = mix(c, BLUE * .8, on * min(1., textureLod(uFace, at, 5.5).a * 1.9)); // the dye stays deep behind the figure, so it can always be read
      c = c * (1. - t.a * on) + t.rgb * on; }
    col += c * w; sum += w;
    if (uAway > 0. && uBroke < 1.) { float k = exp(-max(dCorner(p), 0.) * 1.3) * (1. - uBroke); vec2 o = p.xy - uOff.xy; col += mix(blues(o), inks(GREEN, o + bend, 3.), dye(flow(o * 1.4, uTime * .6), uAway)) * k; sum += k; }
  }
  float fold = 0.; bool folded = false;
  if (uBroke > 0.) for (int i = 0; i < uN; i++) {
    if (uBroke >= 1. && (near_ & (2 << i)) == 0) continue;
    float merge = uE[i].w, w = merge >= 1. ? 1. : exp(-max(dDrop(i, p), 0.) * 1.3); if (w < .01 && merge <= 0.) continue;
    vec3 q = inDrop(i, p);
    if (merge > 0.) { // run together: each dye reaches into the next in slow folds
      if (merge < 1. || !folded) { vec2 o = q.xy + uB[i].xy; fold = o.x + o.y + (flow(o * 1.1 + uSeed * 9., uTime * 1.5) - .5) * 74. + (flow(o.yx * 2. + 40., uTime) - .5) * 26.; folded = true; }
      w = mix(w, exp(-max(max(uB[i].z - fold, fold - uB[i].w), 0.) * .16) + 1e-4, merge); if (merge >= 1. && w < .015) continue; // only once they are wholly one is some dye sure to be left
    }
    vec3 c = inks(uHue[i].rgb, q.xy + bend * 1.4, float(i) + 1.);
    if (uBroke < 1.) c = mix(inks(GREEN, p.xy - uOff.xy, 3.), c, dye(flow(p.xy * 1.4, uTime * .6), uBroke));
    float r = uD[i].w; vec2 l = (q.xy - uE[i].xy + bend * .4) / r; // the logo, floated in the middle
    if (uHue[i].a >= 0. && length(l) < 1.12) {
      float ring = 1. - smoothstep(1.05, 1.1, length(l)), on = uBroke * (1. - uE[i].w) * smoothstep(.25, .75, n.z);
      vec2 cell = vec2(mod(uHue[i].a, 4.), floor(uHue[i].a / 4.)); vec4 t = texture(uLogos, (cell + clamp(l * .5 + .5, .01, .99)) / vec2(4., 3.)); float in_ = 1. - smoothstep(.95, 1., length(l));
      c = mix(c, mix(vec3(1.), t.rgb + (1. - t.a), in_), ring * on);
    }
    col += c * w; sum += w;
  }
  for (int i = 0; i < uBeadN; i++) { float w = exp(-max(length(p - uBead[i].xyz) - uBead[i].w, 0.) * 1.3); col += blues(p.xy) * w; sum += w; }
  return col / sum;
}
/** The shadow a body throws on a level surface at height z, and the light it lets through. */
vec4 thrown(vec2 f, float z) {
  float shade = 0.; vec3 tint = vec3(0.); float all = 1e-4;
  float c0 = uMain.z + mix(7.5, 29., uMainD.x); vec2 off0 = f - CAST * c0 - uMain.xy - 42.;
  if (z < 1. && uMainD.w > 0. && dot(off0, off0) < 6400.) { float c = c0, d = dMain(vec3(f - CAST * c, c)), soft = 3. + c * .2, a = (1. - smoothstep(-soft, soft, d)) * mix(.50, 0., sqrt(clamp(c / 240., 0., 1.))); shade = a; tint += vec3(.02, .05, .62) * a; all += a;
    if (uAway > 0. && uBroke < 1.) { float k = uOff.z + 7.5, e = dCorner(vec3(f - CAST * k, k)), s = 3. + k * .2, b = (1. - smoothstep(-s, s, e)) * .42 * (1. - uBroke); shade = 1. - (1. - shade) * (1. - b); tint += vec3(.01, .34, .26) * b; all += b; } }
  float held = 0.; // the shade of the drop last measured: those run together with it throw the same
  if (uBroke > 0.) for (int i = 0; i < uN; i++) {
    float c = uA[i].z + mix(7.5, uC[i].w, uC[i].y); if (c < z + 4.) continue; vec2 g = f - CAST * (c - z); if (length(g - uA[i].xy) > uE[i].z + 24.) continue;
    if ((uSame & (1 << i)) == 0) { float d = dDrop(i, vec3(g, c)), soft = 2.6 + (c - z) * .2; held = (1. - smoothstep(-soft, soft, d)) * mix(.50, .16, clamp((c - z) / 60., 0., 1.)) * uBroke; }
    float a = held;
    shade = 1. - (1. - shade) * (1. - a); tint += uHue[i].rgb * .42 * a; all += a;
  }
  return vec4(tint / all, shade);
}

/** Notes a body this ray can meet, and widens the stretch to search by where it is inside that body's bounds. */
void meet(vec3 f, vec3 v, vec3 at, float r, float low, float top, int bit, inout float t0, inout float t1) {
  vec3 o = f - at; float m = dot(o, v), k = m * m - dot(o, o) + r * r; if (k <= 0.) return; k = sqrt(k);
  float a = max(-m - k, low / v.z), b = min(-m + k, top / v.z); if (b <= a) return;
  near_ |= bit; t0 = min(t0, a); t1 = max(t1, b);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uPx;
  float a = (px.x - uCam.y) / uCam.x, b = (px.y - uCam.z) / (uCam.x * uView.z), q = uView.w / uView.z, pix = 1.1 / (uCam.x * uPx);
  vec3 f = vec3(a * uView.x - b * uView.y, a * uView.y + b * uView.x, 0.), v = normalize(vec3(-uView.y * q, uView.x * q, 1.));
  // which bodies this ray can meet, and between where and where
  near_ = 0; float t0 = 1e4, t1 = -1e4;
  if (uMainD.w > 0.) { float tall = (uMainD.x > 0. ? 62. : 20. + uOff.z) * uMainD.y; meet(f, v, vec3(uMain.xy + 42., uMain.z + tall * .5), uMainD.x >= 1. ? 44. : 72., uMain.z - 2., uMain.z + tall, 1, t0, t1); }
  if (uBroke >= 1.) for (int i = 0; i < uN; i++) { float tall = max(19., uC[i].y * uC[i].w * 2.1) * uC[i].z; meet(f, v, vec3(uA[i].xy, uA[i].z + tall * .5), uE[i].z + 6., uA[i].z - 2., uA[i].z + tall, 2 << i, t0, t1); }
  for (int i = 0; i < uBeadN; i++) { vec3 b = uBead[i].xyz; meet(f, v, b, uBead[i].w + 3., b.z - 9., b.z + 9., 0, t0, t1); }
  float cover = 0., best = 1e3; bool pill = false; vec3 p = f;
  if (t1 > t0) {
    t0 = max(t0, 0.); float t = t1, d = 0., at = t; bool hit = false;
    for (int i = 0; i < 72; i++) { p = f + v * t; d = map(p); bool g = false; if (uGrip.w > 0.) { float k = dGrip(p); g = k < d; d = min(d, k); } if (d < best) { best = d; at = t; pill = g; } if (d < .035) { hit = true; break; } t -= max(d * .86, .03); if (t < t0) break; }
    cover = hit ? 1. : clamp(1. - best / pix, 0., 1.); // a ray that only grazes an edge covers part of its pixel
    p = f + v * at;
  }
  // the shadow is looked up once: on the surface where that hides the floor, on the floor everywhere else
  bool solid = cover >= 1.; vec4 dim = thrown(solid ? p.xy : f.xy, solid ? p.z : 0.), under = solid ? vec4(0.) : dim; under.a *= mix(1., 1.25, uDark); vec4 outc = vec4(under.rgb * under.a * mix(1., .35, uDark), under.a);
  {
    if (cover > 0.) {
      // the surface's slope, from how the distance changes each way. Written out, not looped: a phone's driver was seen
      // running such a loop only once, which lit the whole surface from one side
      vec2 h = vec2(.28, 0.);
      vec3 n = normalize((pill ? vec3(dGrip(p + h.xyy), dGrip(p + h.yxy), dGrip(p + h.yyx)) : vec3(map(p + h.xyy), map(p + h.yxy), map(p + h.yyx))) - best);
      vec3 c = pill ? vec3(1.) : paint(p, n, v), r = reflect(-v, n), l = normalize(vec3(-.62, -.42, .9));
      if (pill) { vec3 g = inGrip(p); c = mix(vec3(.93, .94, .97), vec3(1.), n.z); c = mix(c, vec3(.03, .055, .105), smoothstep(2.05, 2.25, length(g.xy))); }
      else {
        float lit = dot(n, l), thin = max(0., 1. - abs(dot(n, v)));
        c *= mix(.58, 1.06, smoothstep(-.55, .85, lit)) * mix(.80, 1., smoothstep(0., 7., p.z)); // the side away from the light, and close to the floor
        float through = pow(clamp(dot(normalize(n.xy + 1e-4), normalize(CAST)), 0., 1.), 1.6) * (1. - smoothstep(.0, .75, n.z)) * smoothstep(0., 9., p.z); // light that went in on the left comes out on the right
        c += (c * 1.1 + .05) * through * .55;
        vec4 above = solid ? dim : vec4(0.); c = mix(c, c * .32 + above.rgb * .12, above.a * step(.5, n.z)); // what flies over it shades it
        float sheen = panel(r, normalize(vec3(-.30, -.95, .60)), vec3(1., 0., 0.), vec2(.75, .24)) * .85 + panel(r, normalize(vec3(-.98, .22, .30)), vec3(0., 0., 1.), vec2(.26, .55)) * .62 + panel(r, normalize(vec3(.80, .50, .55)), vec3(0., 0., 1.), vec2(.12, .34)) * .4;
        c = mix(c, vec3(1.), sheen * mix(.80, .62, uDark));
        c = mix(c, mix(vec3(.93, .96, 1.), vec3(.34, .42, .62), uDark), pow(thin, 4.) * .55);
      }
      outc = vec4(c * cover, cover) + outc * (1. - cover);
    }
  }
  frag = outc;
}`;

/** How a body moves on its springs: it stretches along its fall, squashes where it stops, and its top trails its foot. */
type Jelly = { x: number; y: number; z: number; vx: number; vy: number; vz: number; s: number; sv: number; lx: number; ly: number; lvx: number; lvy: number; amp: number };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
function follow(j: Jelly, b: Body, dt: number) {
  if (dt <= 0) return 0;
  const vx = clamp((b.x - j.x) / dt, -900, 900), vy = clamp((b.y - j.y) / dt, -900, 900), vz = clamp((b.z - j.z) / dt, -1400, 1400), hit = j.vz < -60 && vz > j.vz * 0.4 ? -j.vz : 0; // it was falling and has been stopped
  j.sv -= hit * 0.021; j.amp = Math.min(2.6, j.amp + hit * 0.0035 + Math.hypot(vx - j.vx, vy - j.vy) * 0.0012);
  Object.assign(j, { x: b.x, y: b.y, z: b.z, vx, vy, vz });
  const want = 1 + clamp(Math.abs(vz) * 0.0011, 0, 0.34), leanX = clamp(-vx * 0.03, -9, 9), leanY = clamp(-vy * 0.03, -9, 9);
  for (let left = dt; left > 0; left -= 1 / 240) {
    const h = Math.min(left, 1 / 240);
    j.sv += (-430 * (j.s - want) - 8.5 * j.sv) * h; j.s = clamp(j.s + j.sv * h, 0.52, 1.6);
    j.lvx += (-300 * (j.lx - leanX) - 8 * j.lvx) * h; j.lx += j.lvx * h; j.lvy += (-300 * (j.ly - leanY) - 8 * j.lvy) * h; j.ly += j.lvy * h;
  }
  j.amp *= Math.exp(-dt * 2.6);
  return hit;
}

/** Some screens cannot carry this: the graphics are drawn in software, the context is taken away, or even half the pixels
 * come too slowly. Then every scene on the page is told, and is a solid for the rest of the visit. */
export const SOLID = "nest:solid";
export const gaveUp = () => { try { return sessionStorage.getItem(SOLID) === "1"; } catch { return false; } };
const giveUp = () => { try { sessionStorage.setItem(SOLID, "1"); } catch { /* private window: it is asked again next time */ } dispatchEvent(new Event(SOLID)); };

/** Settles when the first liquid on the page is ready. Whatever else needs the graphics driver waits for it: two programs compiling at once freeze a phone. */
let flows = () => {};
export const flowing = new Promise<void>((done) => { flows = done; });

export function createLiquid(canvas: HTMLCanvasElement) {
  if (gaveUp()) return null;
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  const build = (type: number, code: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, code); gl.compileShader(s); return s; };
  // Compiling starts once the canvas has its size: changing that waits for the graphics process, and so for the compiling.
  const prog = gl.createProgram()!; let fragS: WebGLShader | null = null, late = false;
  const begin = () => { const vert = build(gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }");
    fragS = build(gl.FRAGMENT_SHADER, FRAG); gl.attachShader(prog, vert); gl.attachShader(prog, fragS); gl.linkProgram(prog); };
  // It compiles away from the page: nothing here asks the driver a question until it says it is done, since asking would
  // freeze the page while it works. Until then the scenes draw their solid.
  const aside = gl.getExtension("KHR_parallel_shader_compile"); let up = false, asked = 0;
  const ready = () => {
    if (up || gone || !fragS) return up;
    if (aside ? !gl.getProgramParameter(prog, aside.COMPLETION_STATUS_KHR) : asked++ < 30) return false;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error("liquid:", gl.getShaderInfoLog(fragS) || gl.getProgramInfoLog(prog)); gone = true; giveUp(); return false; }
    gl.useProgram(prog); gl.uniform1i(u("uFace"), 0); gl.uniform1i(u("uLogos"), 1); up = true; flows(); if (late) size(); onLoad();
    return true;
  };
  let gone = false; const lost = () => { if (!gone) giveUp(); }; canvas.addEventListener("webglcontextlost", lost);
  gl.bindVertexArray(gl.createVertexArray());
  const places = new Map<string, WebGLUniformLocation | null>(), u = (n: string) => { if (!places.has(n)) places.set(n, gl.getUniformLocation(prog, n)); return places.get(n)!; };
  const sheet = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c.getContext("2d")!; };
  const face = sheet(1, 1), logos = sheet(CELL * 4, CELL * 3);
  const textures = [face, logos].map((c, i) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE); return { c, t }; });
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const send = (i: number) => { gl.activeTexture(gl.TEXTURE0 + i); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textures[i].c.canvas); gl.generateMipmap(gl.TEXTURE_2D); };
  send(0); send(1);
  let onLoad = () => {}, shown = "", quality = 1, wide = 0, high = 0, slow = 0, then = 0;
  LOGOS.forEach((t, i) => { const pic = new Image(); pic.src = `/tokens/${t}.png`; pic.onload = () => { if (gone) return; logos.drawImage(pic, (i % 4) * CELL, Math.floor(i / 4) * CELL, CELL, CELL); send(1); shown = ""; onLoad(); }; });
  const bodies = new Map<string, Jelly>(), rings: { x: number; y: number; at: number; amp: number }[] = [];
  const size = () => { const px = Math.min(devicePixelRatio || 1, 1.6, Math.sqrt(2e6 / Math.max(1, wide * high))) * quality; canvas.width = Math.max(1, Math.round(wide * px)); canvas.height = Math.max(1, Math.round(high * px)); };
  const flat = new Float32Array(MOST * 4), four = (name: string, rows: number[][]) => { flat.fill(0); rows.forEach((r, i) => flat.set(r, i * 4)); gl.uniform4fv(u(name), flat.subarray(0, Math.max(4, rows.length * 4))); };

  return {
    ready,
    heard(f: () => void) { onLoad = f; },
    fit(w: number, h: number) { if (w === wide && h === high) return; wide = w; high = h; if (fragS && !up) { late = true; return; } size(); if (!fragS && w && h) begin(); },
    /** A ring on the surface, spreading from a point of it. */
    ring(x: number, y: number, amp: number, time: number) { rings.push({ x, y, at: time, amp }); if (rings.length > RINGS) rings.shift(); },
    frame(p: Pour, dt: number, full = true) {
      // a screen this cannot keep up with gets fewer pixels, not fewer frames
      const now = performance.now(), gap = now - then; then = now;
      if (dt > 0 && !p.still) { // a phone saving power runs at 30 on purpose: that costs a little sharpness, never the liquid. At rest it is drawn far less often
        const long = full ? 24 : 130, least = gap > (full ? 40 : 130) ? 0.5 : 0.8;
        slow = gap > (full ? 100 : 130) ? slow + 4 : gap > long ? slow + 1 : Math.max(0, slow - 0.5);
        if (slow > 14 && quality > least) { quality = Math.max(least, quality * 0.82); slow = -10; size(); }
        else if (slow > 40) { if (gap > (full ? 50 : 130) && quality <= 0.5) giveUp(); slow = 0; }
      }
      const seen = new Set<string>();
      const spring = (b: Body) => {
        seen.add(b.key); let j = bodies.get(b.key);
        if (!j) bodies.set(b.key, (j = { ...b, vx: 0, vy: 0, vz: 0, s: 1, sv: 0, lx: 0, ly: 0, lvx: 0, lvy: 0, amp: 0 }));
        if (p.still) Object.assign(j, { ...b, vx: 0, vy: 0, vz: 0, s: 1, sv: 0, lx: 0, ly: 0, amp: 0 });
        else { const hit = follow(j, b, dt); if (hit > 90) this.ring(b.x + (b.key === "main" ? 42 : 0), b.y + (b.key === "main" ? 42 : 0), clamp(hit * 0.004, 0.5, 2.4), p.time); }
        return j;
      };
      const main = p.main ?? { key: "", x: 0, y: 0, z: 0, air: 0 }, m = p.main ? spring(p.main) : { s: 1, amp: 0, lx: 0, ly: 0 }, drops = p.drops.slice(0, MOST).map((d) => ({ d, j: spring(d) }));
      for (const k of bodies.keys()) if (!seen.has(k)) bodies.delete(k);
      if (p.face.key && p.face.key !== shown) { shown = p.face.key; if (face.canvas.width !== FACE) face.canvas.width = face.canvas.height = FACE; face.setTransform(1, 0, 0, 1, 0, 0); face.clearRect(0, 0, FACE, FACE); face.scale(FACE / 84, FACE / 84); p.face.draw(face); send(0); }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u("uRes"), canvas.width, canvas.height); gl.uniform1f(u("uPx"), canvas.width / Math.max(1, wide)); gl.uniform1f(u("uTime"), p.still ? 4 : p.time % 1000); gl.uniform1f(u("uDark"), p.dark ? 1 : 0);
      gl.uniform3f(u("uCam"), p.cam.k, p.cam.x, p.cam.y); gl.uniform4f(u("uView"), ...p.view);
      gl.uniform3f(u("uMain"), main.x, main.y, main.z); gl.uniform4f(u("uMainD"), main.air, m.s, m.amp, p.main ? 1 : 0); gl.uniform4f(u("uWall"), ...(p.wall ?? [1, 0, 0, 0] as const)); gl.uniform2f(u("uMainE"), m.lx, m.ly);
      gl.uniform1f(u("uSlide"), p.slide); gl.uniform2f(u("uEnds"), ...p.ends); gl.uniform1f(u("uRun"), p.run); gl.uniform1f(u("uAway"), p.away); gl.uniform1f(u("uBroke"), p.broke); gl.uniform3f(u("uOff"), ...p.off);
      gl.uniform1i(u("uBeadN"), Math.min(BEADS, p.beads.length)); gl.uniform1f(u("uFaceA"), p.face.alpha); gl.uniform4f(u("uGrip"), ...p.grip);
      four("uBead", p.beads.slice(0, BEADS)); four("uRing", rings.map((r) => [r.x, r.y, p.time - r.at, p.time - r.at < 3 ? r.amp : 0]));
      gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
      const sharp = canvas.width / Math.max(1, wide), [cos, sin, flatly, rise] = p.view, { k, x: cx, y: cy } = p.cam; let from = 0;
      for (const part of p.parts ?? [{ count: drops.length, left: 0, right: wide }]) {
        const mine = drops.slice(from, from + part.count), n = mine.length; from += part.count;
        // only where there is something to draw: around each body, and around the shadow it throws
        let x0 = wide, x1 = 0, y0 = high, y1 = 0;
        const around = (x: number, y: number, z: number, rx: number, ry: number, tall: number) => { const sx = cx + (x * cos + y * sin) * k, sy = cy + ((y * cos - x * sin) * flatly - z * rise) * k; x0 = Math.min(x0, sx - rx * k); x1 = Math.max(x1, sx + rx * k); y0 = Math.min(y0, sy - (ry + tall * rise) * k); y1 = Math.max(y1, sy + ry * k); };
        if (p.main) {
          const wideS = (42 / Math.sqrt(Math.min(1, m.s))) * (cos + sin), loose = 7 + Math.hypot(m.lx, m.ly) + m.amp * 3 + (p.broke < 1 && p.away > 0 ? 9 : 0), x = main.x + 42, y = main.y + 42, c = main.z + 7.5 + 21.5 * main.air, soft = 3 + c * 0.2;
          around(x, y, main.z, wideS + loose, wideS * flatly + loose, 20 * m.s + (p.broke < 1 ? p.off[2] : 0));
          if (main.air > 0) around(x, y, main.z + 29.3 * m.s, 33 * Math.max(m.s, 1.2), 33 * Math.max(m.s, 1.2), 0);
          if (c < 240) around(x + c * 0.34, y + c * 0.3, 0, wideS + soft + 3, wideS * flatly + soft + 3, 0);
        }
        for (const { d, j } of mine) { const c = d.z + 9 + 6 * d.ball, soft = 3 + c * 0.2, reach = d.bound + Math.hypot(j.lx, j.ly); around(d.x, d.y, d.z, reach, reach, 22); around(d.x + c * 0.34, d.y + c * 0.3, 0, d.bound + soft - 6, d.bound + soft - 6, 0); }
        for (const [x, y, z, r] of p.beads) around(x, y, z, r + 3, r + 3, 0);
        x0 = Math.max(part.left, x0); x1 = Math.min(part.right, x1); y0 = Math.max(0, y0); y1 = Math.min(high, y1);
        if (x1 <= x0 || y1 <= y0) continue;
        gl.scissor(Math.floor(x0 * sharp), Math.floor((high - y1) * sharp), Math.ceil((x1 - x0) * sharp) + 1, Math.ceil((y1 - y0) * sharp) + 1);
        // stocks run together and lying still are all the same block: one is measured, a little fuller, as many joined ones are
        const one = n > 1 && mine.every(({ d, j }) => d.merge >= 1 && Math.abs(j.s - 1) < 0.004 && Math.abs(j.lx) + Math.abs(j.ly) < 0.06 && j.amp < 0.02);
        let fuller = 0; if (one) for (let i = 1; i < n; i++) { const h = Math.max(0, 7 - fuller) / 7; fuller += h * h * 1.75; }
        gl.uniform1i(u("uN"), n); gl.uniform1i(u("uSame"), one ? (1 << n) - 2 : 0); gl.uniform1f(u("uSeed"), from);
        four("uA", mine.map(({ d }) => [d.x, d.y, d.z, d.side])); four("uB", mine.map(({ d }) => [...d.from, ...d.band])); four("uC", mine.map(({ d, j }) => [d.tile, d.ball, j.s, Math.cbrt((d.side * d.side * 15 * 3) / (4 * Math.PI))]));
        four("uD", mine.map(({ d, j }) => [j.lx, j.ly, j.amp, d.reach])); four("uE", mine.map(({ d }) => [...(d.merge >= 1 ? [fuller, 0] : d.logoAt), d.bound, d.merge])); four("uHue", mine.map(({ d }) => [...d.hue, LOGOS.indexOf(d.logo)]));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    },
    clear() { gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); bodies.clear(); },
    /** Whether something is still shaking, so the page keeps drawing at full rate. */
    lively: (time: number) => rings.some((r) => time - r.at < 1.6) || [...bodies.values()].some((j) => Math.abs(j.sv) > 0.05 || Math.abs(j.lvx) + Math.abs(j.lvy) > 0.3 || j.amp > 0.03),
    quality: () => quality,
    /** Ends it, and leaves its canvas empty: a solid may be drawn underneath from here on. */
    stop() { gone = true; gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); canvas.removeEventListener("webglcontextlost", lost); textures.forEach(({ t }) => gl.deleteTexture(t)); gl.deleteProgram(prog); },
  };
}
export type Liquid = NonNullable<ReturnType<typeof createLiquid>>;
