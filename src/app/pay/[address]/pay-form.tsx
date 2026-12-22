"use client";

// The pay page in the site's frame, with the real thing behind it: Base Account's own payment kit, which carries Nest's
// builder code, and what has arrived at the address on Base.
import { useEffect, useState } from "react";
import { LiveFrame } from "../../design/directions/parts";
import { PayRequest, type Arrivals, type Asked, type Kit } from "../../design/directions/pay-request";
import { Toaster, toast } from "../../ui";
import a from "../../app-parts.module.css";
import p from "../../plain.module.css";
import s from "../../design/directions/pay-request.module.css";

const arrivals: Arrivals = (to, from) => fetch(`/api/received?to=${to}${from ? `&from=${from}` : ""}`).then((r) => r.json());

export function PayForm(asked: Asked) {
  const [sdk, setSdk] = useState<Kit | null>(null);
  // Loaded up front: an import awaited inside the click can get the wallet popup blocked on phones.
  useEffect(() => { import("@base-org/account/browser").then(setSdk).catch(() => toast("Unable to load Base Pay. Reload the page.", { duration: Infinity })); }, []);
  return (
    <div className={s.wide}>
      <LiveFrame ground="plain" header={{ nav: <></>, right: null }}>
        <PayRequest {...asked} sdk={sdk} arrivals={arrivals} />
        <div className={p.foot}><footer className={a.site}><a href="/terms">Terms and privacy</a></footer></div>
      </LiveFrame>
      <Toaster />
    </div>
  );
}
