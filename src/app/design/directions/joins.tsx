"use client";

// How the landing's story is joined by the visitor's scroll: the steps set which beat of the sample payment its cards show.
import { useEffect, useState } from "react";

/** Which beat of the payment the scroll is on, where the row is pinned beside its steps: null above the steps (the page
 * at rest), 0 before it lands, 1 landed, 2 split, then one beat per buy across the last step, and past them a number
 * above 3 + buys for the page at rest again. Read from where the steps sit against the middle of the screen. */
export function useWalk(list: React.RefObject<HTMLElement | null>, on: boolean, buys: number) {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!on) { setAt(null); return; }
    let raf = 0;
    const read = () => {
      raf = 0;
      const items = [...(list.current?.children ?? [])], mid = innerHeight / 2;
      let i = -1;
      items.forEach((el, k) => { if (el.getBoundingClientRect().top < mid) i = k; });
      if (i < 3) return setAt(i < 0 ? null : i);
      const r = items[3].getBoundingClientRect(), p = Math.min(0.999, Math.max(0, (mid - r.top) / r.height));
      setAt(3 + Math.floor(p * (buys + 2)));
    };
    const ask = () => { raf ||= requestAnimationFrame(read); };
    read();
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    return () => { removeEventListener("scroll", ask); removeEventListener("resize", ask); cancelAnimationFrame(raf); };
  }, [list, on, buys]);
  return at;
}
