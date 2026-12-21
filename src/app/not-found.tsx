import { Signpost } from "@phosphor-icons/react/dist/ssr";
import { Plain } from "./plain";
import d from "./design/directions/d4.module.css";
import p from "./plain.module.css";

export const metadata = { title: "Nest: page not found" };

export default function NotFound() {
  return (
    <Plain>
      <section className={`${d.card} ${p.box}`} aria-labelledby="missing-title">
        <span className={p.well}><Signpost size={24} aria-hidden /></span>
        <h1 className={p.title} id="missing-title">Page not found</h1>
        <a className={`${d.pill} ${d.cta} ${p.go}`} href="/">Go to Nest</a>
      </section>
    </Plain>
  );
}
