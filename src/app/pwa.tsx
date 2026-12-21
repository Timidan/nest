"use client";

import { useEffect, useState } from "react";

// What makes Nest behave as an installed app: the service worker (offline page only) and an Install button for
// browsers that offer one. iPhones have no install prompt: there the way in is Share, then Add to Home Screen.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/** Registers the service worker once the page has loaded. Production only, so development never meets a cached page. */
export function Pwa() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); };
    if (document.readyState === "complete") register();
    else { addEventListener("load", register, { once: true }); return () => removeEventListener("load", register); }
  }, []);
  return null;
}

/** True when Nest is running from the home screen, in its own window. */
export const standalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** An Install button, shown only where the browser offers to install and Nest is not installed yet. */
export function InstallButton({ className, children = "Install app" }: { className?: string; children?: React.ReactNode }) {
  const [offer, setOffer] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const keep = (e: Event) => { e.preventDefault(); setOffer(e as InstallEvent); };
    const done = () => setOffer(null);
    addEventListener("beforeinstallprompt", keep);
    addEventListener("appinstalled", done);
    return () => { removeEventListener("beforeinstallprompt", keep); removeEventListener("appinstalled", done); };
  }, []);
  if (!offer) return null;
  return <button type="button" className={className} onClick={async () => { await offer.prompt(); await offer.userChoice; setOffer(null); }}>{children}</button>;
}
