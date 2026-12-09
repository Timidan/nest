"use client";

import { useEffect, useId, useRef } from "react";
import { BASE_D, letterAt, mountMark, ONCE_FROM, ONCE_TO, REED_D, RIM_D } from "./mark-animation";

// The Catchstitch mark and the Nest wordmark, same geometry as design/logo/concept-1-catchstitch-v2.html.
const LETTERS = [
  { d: "M2 74v-3c5-1 7-3 7-10V21c0-6-2-9-8-10V8h18l37 47V22c0-7-2-10-10-11V8h23v3c-6 1-8 4-8 11v53h-5L15 23v38c0 7 2 9 10 10v3z" },
  { x: 68, d: "M42 62c-4 8-11 13-21 13C8 75 0 66 0 52c0-15 10-26 23-26 12 0 19 8 19 20l-30 7c2 9 7 15 15 15 5 0 9-3 13-8zm-30.5-14.5L30 43c0-8-3-12-8-12-7 0-11 8-10.5 16.5z", evenodd: true },
  { x: 113, d: "M35 30l-1 12-3 .4C29 35 25 31 19 31c-5 0-8 2-8 6 0 5 5 7 12 10 9 4 14 8 14 15 0 9-8 14-19 14-6 0-13-2-18-5l1-13h3c2 8 7 13 14 13 5 0 9-3 9-7 0-5-5-7-12-10C6 50 2 46 2 39c0-8 8-13 18-13 6 0 11 2 15 4z" },
  { x: 151, d: "M4 33H0v-4c7-3 12-8 16-16h4v15h14l-1 5H20v26c0 7 2 10 7 10 3 0 5-1 8-4l2 2c-4 5-8 9-15 9-9 0-14-5-14-15V33z" },
];

function StaticMark({ id }: { id: string }) {
  return (
    <>
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
          <rect x="-20" y="-20" width="140" height="140" fill="white" />
          <path d={RIM_D} fill="black" stroke="black" strokeWidth="6" />
        </mask>
      </defs>
      <g fill="var(--ink)">
        <path d={BASE_D} />
        <g mask={`url(#${id})`}>
          <path d={REED_D} fill="var(--mark-accent)" stroke="var(--bg)" strokeWidth="6" paintOrder="stroke" />
        </g>
        <path d={RIM_D} />
      </g>
    </>
  );
}

/**
 * The pay-in choice, drawn from the mark: the reed is the payment, the bowl is your wallet. Public: the reed draws in
 * from outside, its whole path in view. Private: it travels in and only its end inside the bowl stays, so where it came
 * from can't be seen (the pool pays it out unlinked). Each plays once when chosen (`play` counts choices; 0 is still).
 */
const REED_LINE = "M82 15C84.5 28 81.5 43 71.5 56C58.5 73 37.5 82 17 78"; // the reed's centre line (mark-animation.ts)
export function ModeMark({ mode, play = 0, size = 24 }: { mode: "public" | "private"; play?: number; size?: number }) {
  const id = "p" + useId().replace(/[^a-z0-9]/gi, "");
  return (
    <svg key={play} className="mode-mark" data-mode={mode} data-play={play > 0 || undefined} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <mask id={`${id}r`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
          <rect x="-20" y="-20" width="140" height="140" fill="white" />
          <path d={RIM_D} fill="black" stroke="black" strokeWidth="6" />
        </mask>
        <mask id={`${id}s`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
          <path className="mode-reed" d={REED_LINE} pathLength={1} fill="none" stroke="white" strokeWidth="26" />
        </mask>
      </defs>
      <g fill="currentColor">
        <path className="mode-base" d={BASE_D} />
        <g mask={`url(#${id}r)`}><g mask={`url(#${id}s)`}><path d={REED_D} fill="var(--mark-accent)" stroke="var(--cut, var(--bg))" strokeWidth="6" paintOrder="stroke" /></g></g>
        <path d={RIM_D} />
      </g>
    </svg>
  );
}

export function NestMark({ size = 24 }: { size?: number }) {
  const id = "u" + useId().replace(/[^a-z0-9]/gi, "");
  return <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true"><StaticMark id={id} /></svg>;
}

export function Wordmark({ height = 18 }: { height?: number }) {
  return (
    <svg className="wordmark" height={height} viewBox="0 6 190 72" role="img" aria-label="Nest" fill="var(--ink)">
      {LETTERS.map((l, i) => (
        <path key={i} d={l.d} transform={l.x ? `translate(${l.x})` : undefined} fillRule={l.evenodd ? "evenodd" : undefined} />
      ))}
    </svg>
  );
}

/**
 * The logo with its animation: payments arrive as strands, wind into a bowl, the invested shares line up and are
 * threaded through, then the letters rise in. It plays once per visit; the finished logo is what is rendered first,
 * so it is there without scripts and under reduced motion.
 */
export function AnimatedLockup({ size = 52 }: { size?: number }) {
  const id = "a" + useId().replace(/[^a-z0-9]/gi, "");
  const still = useRef<SVGGElement>(null), live = useRef<SVGGElement>(null), word = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || sessionStorage.getItem("nest.sting")) return;
    const host = live.current!, rest = still.current!;
    const letters = [...word.current!.querySelectorAll<SVGGElement>("g")];
    const render = mountMark(host, id, size < 80 ? 1.5 : 1);
    rest.style.display = "none";
    let frame = 0, start = 0;
    const finish = () => {
      host.replaceChildren();
      rest.style.display = "";
      letters.forEach((g) => { g.removeAttribute("transform"); g.style.opacity = ""; });
    };
    const tick = (now: number) => {
      start ||= now;
      const t = ONCE_FROM + (now - start);
      if (t >= ONCE_TO) { sessionStorage.setItem("nest.sting", "1"); return finish(); } // played through: not again this visit
      render(t);
      letters.forEach((g, j) => { const { dy, opacity } = letterAt(t, j); g.setAttribute("transform", `translate(0 ${dy.toFixed(2)})`); g.style.opacity = String(opacity); });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); finish(); };
  }, [id, size]);
  return (
    <span className="lockup" role="img" aria-label="Nest">
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ overflow: "visible" }}>
        <g ref={still}><StaticMark id={`${id}-s`} /></g>
        <g ref={live} />
      </svg>
      <svg ref={word} height={size * 0.6} viewBox="0 6 190 72" aria-hidden="true" fill="var(--ink)" style={{ overflow: "visible" }}>
        {LETTERS.map((l, i) => (
          <g key={i}><path d={l.d} transform={l.x ? `translate(${l.x})` : undefined} fillRule={l.evenodd ? "evenodd" : undefined} /></g>
        ))}
      </svg>
    </span>
  );
}
