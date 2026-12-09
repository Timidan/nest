"use client";

import { useEffect, useRef } from "react";

// The page's background: one WebGL canvas fixed behind everything, kept faint so ink on paper always reads.
// Colours come from the stylesheet (--bg, --ink, --accent), so a change of accent recolours the ground too.
// 30 frames a second, paused while the tab is hidden, one still frame under reduced motion, plain paper without WebGL.
export type GroundKind = "none" | "weave" | "flow" | "contour" | "dapple";

const COMMON = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uDpr, uTime;
uniform vec3 uGround, uInk, uAccent;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int k = 0; k < 4; k++) { v += a * noise(p); p = p * 2.02 + vec2(1.7, 9.2); a *= 0.5; }
  return v / 0.9375;
}
vec2 px() { vec2 c = gl_FragCoord.xy / uDpr; return vec2(c.x, uRes.y - c.y); }
vec4 finish(vec3 col) { return vec4(col + (hash(gl_FragCoord.xy) - 0.5) * 0.012, 1.0); } // grain stops banding
`;

const FRAGS: Record<Exclude<GroundKind, "none">, string> = {
  // Over-under threads, like the logo, showing in patches as light drifts across the cloth.
  weave: `void main() {
    vec2 p = px();
    float t = uTime * 0.03;
    vec2 q = p + 14.0 * vec2(fbm(p / 380.0 + vec2(t, 0.0)) - 0.5, fbm(p / 380.0 + vec2(4.0, -t)) - 0.5);
    vec2 g = q / 11.0, f = fract(g) - 0.5, id = floor(g);
    float warp = smoothstep(0.36, 0.24, abs(f.x)) * (0.75 + 0.25 * cos(f.x * 10.0));
    float weft = smoothstep(0.36, 0.24, abs(f.y)) * (0.75 + 0.25 * cos(f.y * 10.0));
    float v = mod(id.x + id.y, 2.0) > 0.5 ? max(warp, weft * 0.45) : max(weft, warp * 0.45);
    float light = smoothstep(0.38, 0.78, fbm(p / 640.0 + vec2(t * 0.7, -t * 0.5)));
    gl_FragColor = finish(mix(uGround, uInk, v * mix(0.012, 0.07, light)));
  }`,
  // A soft current in the accent, stronger toward the foot of the screen.
  flow: `void main() {
    vec2 p = px();
    vec2 uv = p / 620.0;
    float t = uTime * 0.04;
    vec2 bend = vec2(fbm(uv * 1.2 + vec2(t, 0.0)), fbm(uv * 1.2 + vec2(3.7, -t)));
    float n = fbm(uv * 0.9 + bend * 1.9 + vec2(0.0, t * 0.6));
    float depth = mix(0.3, 1.0, smoothstep(0.0, uRes.y, p.y));
    gl_FragColor = finish(mix(uGround, uAccent, smoothstep(0.35, 0.78, n) * 0.17 * depth));
  }`,
  // Hairline contours of a slow field, every fifth line in the accent: a map that redraws itself.
  contour: `float t;
  float field(vec2 q) { return fbm(q / 560.0 + vec2(t, -t * 0.6)); }
  void main() {
    vec2 p = px();
    t = uTime * 0.012;
    float n = field(p), k = 16.0;
    vec2 e = vec2(1.5, 0.0);
    vec2 grad = vec2(field(p + e.xy) - field(p - e.xy), field(p + e.yx) - field(p - e.yx)) / 3.0;
    float d = (0.5 - abs(fract(n * k) - 0.5)) / max(length(grad) * k, 1e-5);
    float line = 1.0 - smoothstep(0.35, 1.1, d);
    float index = mod(floor(n * k + 0.5), 5.0) < 0.5 ? 1.0 : 0.0;
    gl_FragColor = finish(mix(uGround, mix(uInk, uAccent, index), line * mix(0.08, 0.2, index)));
  }`,
  // Sun through leaves: soft shade that sways back and forth, from the backgrounds video.
  dapple: `void main() {
    vec2 p = px();
    vec2 uv = p / 300.0;
    float t = uTime * 0.12;
    vec2 sway = vec2(sin(t * 0.9), cos(t * 0.7)) * 0.08;
    float n = fbm(uv + sway + 0.5 * vec2(fbm(uv * 1.7 + t * 0.15), fbm(uv * 1.7 - t * 0.12)));
    float lit = smoothstep(0.48, 0.66, n);
    vec3 shade = mix(uGround, uInk, 0.055);
    vec3 sun = mix(uGround, vec3(1.0, 0.985, 0.94), 0.6);
    gl_FragColor = finish(mix(shade, sun, lit));
  }`,
};
const VERT = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";

function rgb(name: string): [number, number, number] {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim().match(/^#([0-9a-f]{6})$/i)?.[1] ?? "808080";
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export function Ground({ kind }: { kind: GroundKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    canvas.style.opacity = "0";
    if (kind === "none") return;
    const gl = canvas.getContext("webgl", { antialias: false });
    if (!gl) return;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, COMMON + FRAGS[kind]));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);

    let time = 30, last = 0, frame = 0;
    const paint = () => {
      gl.uniform1f(u("uTime"), time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.style.opacity = "1";
    };
    const colours = () => {
      gl.uniform3fv(u("uGround"), rgb("--bg"));
      gl.uniform3fv(u("uInk"), rgb("--ink"));
      gl.uniform3fv(u("uAccent"), rgb("--accent"));
    };
    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 1); // a faint, soft ground gains nothing from more pixels
      canvas.width = Math.round(innerWidth * dpr);
      canvas.height = Math.round(innerHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u("uRes"), innerWidth, innerHeight);
      gl.uniform1f(u("uDpr"), dpr);
      paint();
    };
    const tick = (ms: number) => {
      frame = requestAnimationFrame(tick);
      const gone = ms - last;
      if (gone < 33 || document.hidden) return;
      last = ms;
      time += Math.min(gone, 100) / 1000;
      paint();
    };
    colours();
    resize();
    const recolour = new MutationObserver(() => { colours(); paint(); });
    recolour.observe(document.documentElement, { attributes: true, attributeFilter: ["data-variant", "data-theme"] });
    addEventListener("resize", resize);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      recolour.disconnect();
      removeEventListener("resize", resize);
      gl.deleteProgram(prog);
    };
  }, [kind]);
  return <canvas ref={ref} className="ground" aria-hidden="true" />;
}
