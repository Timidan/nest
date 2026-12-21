"use client";
import { useEffect, useState } from "react";
import { LockupOpening } from "../directions/marks";

// The long opening alone, centred, as a preloader would show it. ?h= sets its height in px.
export function Preloader() {
  const [h, setH] = useState(160), [play, setPlay] = useState(0);
  useEffect(() => { const q = Number(new URLSearchParams(location.search).get("h")); if (q) setH(q); const t = setTimeout(() => setPlay(1), 600); return () => clearTimeout(t); }, []);
  return (
    <main style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", background: "#f0f2f7" }}>
      <LockupOpening height={h} play={play} long />
    </main>
  );
}
