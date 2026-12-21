"use client";

import { useEffect, useState } from "react";
import { D1 } from "./d1";
import { D2 } from "./d2";
import { D3 } from "./d3";
import { D4 } from "./d4";
import { OnePayment } from "./one-payment";
import { PayRequest } from "./pay-request";
import { Story } from "./story";
import { Hints, Seg } from "./shared";
import { BrandPortal } from "./system";
import s from "./shared.module.css";

type Dir = "B" | "0" | "1" | "2" | "3";
type View = "app" | "landing" | "setup" | "story" | "block" | "pay";
const DIRS = [["B", "Brand"], ["0", "Live"], ["1", "1 Payment account"], ["2", "2 Trading desk"], ["3", "3 Statement"]] as const;
const VIEWS = [["app", "App"], ["landing", "Landing"]] as const;
const LIVE_VIEWS = [["setup", "Setup"], ["app", "App"], ["landing", "Landing"], ["story", "Story"], ["block", "One payment"], ["pay", "Pay page"]] as const;
const STUFF = [["liquid", "Liquid"], ["solid", "Solid"]] as const;
const DEPTHS = [[0, "Flatter"], [1, "Middle"], [2, "Richer"]] as const;

/** The switcher. The address keeps the choice (#0-app), so a direction can be linked and reloaded; ?bare hides this bar for recordings. */
export function Directions() {
  const [dir, setDir] = useState<Dir>("B");
  const [view, setView] = useState<View>("app");
  const [depth, setDepth] = useState<0 | 1 | 2>(1);
  const [stuff, setStuff] = useState<"liquid" | "solid">("liquid"); // what the payment is made of on the two newest pages (?solid)
  const [bare, setBare] = useState(false);
  const [phone, setPhone] = useState(false); // ?phone=1: the story with the phone's own first row
  const [payer, setPayer] = useState(false); // the address is a sample pay link (?pay=…)
  const [ready, setReady] = useState(false); // the address has been read once; only then does a choice write it back
  useEffect(() => {
    const read = () => {
      const m = location.hash.match(/^#([B0123])-(app|landing|setup|story|block|pay)$/);
      if (m) { setDir(m[1] as Dir); setView(m[2] as View); }
    };
    read();
    const q = new URLSearchParams(location.search);
    setBare(q.has("bare") || q.has("pay"));
    setPayer(q.has("pay"));
    if (q.has("solid")) setStuff("solid");
    setPhone(q.get("phone") === "1");
    if (q.get("depth")) setDepth(Math.min(2, Math.max(0, Number(q.get("depth")))) as 0 | 1 | 2);
    setReady(true);
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);
  useEffect(() => { if (ready) { history.replaceState(null, "", `${location.search}#${dir}-${view}`); scrollTo({ top: 0 }); } }, [dir, view, ready]);
  const flat = view === "app" || view === "setup" ? "app" : "landing"; // the other directions have no setup or story page
  return (
    <Hints>
      {!bare && (
        <div className={s.bar}>
          <Seg label="Direction" value={dir} onChange={setDir} options={DIRS} />
          {dir === "B" ? null : dir === "0" ? <Seg label="Page" value={view} onChange={setView} options={LIVE_VIEWS} /> : <Seg label="Page" value={flat} onChange={setView} options={VIEWS} />}
          {dir === "0" && <>
            {view === "block" || view === "pay" ? <Seg label="Payment" value={stuff} onChange={setStuff} options={STUFF} /> : <Seg label="Depth" value={depth} onChange={setDepth} options={DEPTHS} />}
          </>}
          <a href="/design">Today&rsquo;s look</a>
          <span className={s.barNote}>Example figures.</span>
        </div>
      )}
      <div style={{ display: "contents", "--bar-h": bare ? "0px" : "44px" } as React.CSSProperties}>
        {dir === "B" && <BrandPortal />}
        {dir === "0" && (view === "block" ? <OnePayment key={stuff} depth={depth} liquid={stuff === "liquid"} /> : view === "pay" ? <PayRequest key={stuff} depth={depth} liquid={stuff === "liquid"} /> : view === "story" ? <Story depth={depth} phone={phone} /> : <D4 view={view} depth={depth} tint="blue" ground="lines" onView={setView} payer={payer} />)}
        {dir === "1" && <D1 view={flat} />}
        {dir === "2" && <D2 view={flat} />}
        {dir === "3" && <D3 view={flat} />}
      </div>
    </Hints>
  );
}
