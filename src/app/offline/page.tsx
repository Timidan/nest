import { WifiSlash } from "@phosphor-icons/react/dist/ssr";
import { Plain, Reload } from "../plain";
import d from "../design/directions/d4.module.css";
import p from "../plain.module.css";

export const metadata = { title: "Nest: you are offline", robots: { index: false } };

// Shown by the service worker when a page is opened without a connection.
export default function Offline() {
  return (
    <Plain>
      <section className={`${d.card} ${p.box}`} aria-labelledby="offline-title">
        <span className={p.well}><WifiSlash size={24} aria-hidden /></span>
        <h1 className={p.title} id="offline-title">You are offline</h1>
        <p className={p.line}>Nest needs a connection to show your account. Your money is on Base and is not affected.</p>
        <Reload className={`${d.pill} ${d.cta} ${p.go}`} />
      </section>
    </Plain>
  );
}
