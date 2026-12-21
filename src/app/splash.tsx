"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { LockupOpening, LONG_END, type Tone } from "./design/directions/marks";

// The logo's long opening as the app's preloader, once per device: the first launch from the home screen, and the first
// time /app opens in a browser. The layout's head script (SPLASH) raises html[data-splash] before the first paint, so
// the page colour covers the app from its first frame (globals.css); <Splash> then plays the opening on it and lets the
// app, or its skeleton, show through. A tap or a key skips it. Reduced motion skips it altogether.

export function Splash() {
  const path = usePathname();
  const [h, setH] = useState(0), [tone, setTone] = useState<Tone>("colour"), [out, setOut] = useState(false);
  useLayoutEffect(() => { // also a move into /app without a page load, before that page paints
    (window as Window & { nestSplash?: () => void }).nestSplash?.();
    const root = document.documentElement;
    if (!("splash" in root.dataset)) return;
    setTone(root.dataset.theme === "dark" ? "onDark" : "colour");
    setH(Math.min(160, Math.round((innerWidth - 96) / 3.35))); // the lockup is 3.35 times as wide as it is tall
  }, [path]);
  useEffect(() => {
    if (!h) return;
    const skip = () => setOut(true), t = setTimeout(skip, (LONG_END + 0.4) * 1000);
    addEventListener("keydown", skip);
    return () => { clearTimeout(t); removeEventListener("keydown", skip); };
  }, [h]);
  useEffect(() => {
    if (!out) return;
    const t = setTimeout(() => { delete document.documentElement.dataset.splash; setH(0); setOut(false); }, 300);
    return () => clearTimeout(t);
  }, [out]);
  return (
    <div className="splash" data-out={out || undefined} aria-hidden onClick={() => setOut(true)}>
      {h > 0 && <LockupOpening height={h} play={1} long tone={tone} />}
    </div>
  );
}
