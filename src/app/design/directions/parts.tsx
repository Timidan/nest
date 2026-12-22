"use client";

// Shared parts in the approved style for the rest of the app: a sheet, a notice, the page frame for plain pages, and
// light or dark kept on <html>. Built from the approved screens' own styles (d4, rule-sheet), so nothing new is invented.
import { useContext, useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Dialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import { CaretDown, Info, Warning, X } from "@phosphor-icons/react";
import { LiveShell, Theme, type LiveModel } from "./d4";
import d from "./d4.module.css";
import r from "./rule-sheet.module.css";
import p from "./parts.module.css";

/** Light or dark, kept on <html data-theme> (layout.tsx sets it before the first paint). Flipping opens the new theme as
 * a circle from the button, where the browser can. */
export function useHtmlTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement, read = () => setDark(root.dataset.theme === "dark");
    read();
    const obs = new MutationObserver(read);
    obs.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);
  const flip = (e: React.MouseEvent) => {
    const root = document.documentElement, next = root.dataset.theme === "dark" ? "light" : "dark";
    const apply = () => { root.dataset.theme = next; localStorage.setItem("nest.theme", next); setDark(next === "dark"); };
    const doc = document as Document & { startViewTransition?: (go: () => void) => { finished: Promise<void> } };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !doc.startViewTransition) return apply();
    const box = e.currentTarget.getBoundingClientRect();
    root.style.setProperty("--wipe-x", `${box.left + box.width / 2}px`);
    root.style.setProperty("--wipe-y", `${box.top + box.height / 2}px`);
    root.dataset.wipe = "";
    doc.startViewTransition(() => flushSync(apply)).finished.finally(() => { delete root.dataset.wipe; });
  };
  return { dark, flip };
}

/** A plain page (terms, a pay link, offline, not found) in the approved frame: backdrop, header, theme and foot. */
export function LiveFrame({ header, foot, ground, children }: { header?: LiveModel["header"]; foot?: ReactNode; ground?: "lines" | "plain"; children: ReactNode }) {
  const { dark, flip } = useHtmlTheme();
  return <LiveShell dark={dark} onFlip={flip} header={header ?? { right: <></>, nav: <></> }} foot={foot} ground={ground}>{children}</LiveShell>;
}

/** A sheet in the approved style: grab handle on phones, title, round close, a scrolling body and an optional fixed foot
 * for the sheet's one action. It takes the theme of the page it opens over. */
export function LiveSheet({ open, onClose, title, children, foot, center, persistent }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; foot?: ReactNode;
  center?: boolean; // opens in the middle on every screen and never swipes away: a Dialog, which has the Drawer's parts
  persistent?: boolean; // a click outside leaves it open; the close button and Escape still close it
}) {
  const theme = useContext(Theme);
  const P = (center ? Dialog : Drawer) as typeof Drawer, c = center ? p.center : "";
  return (
    <P.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }} disablePointerDismissal={persistent}>
      <P.Portal>
        <P.Backdrop className={`${d.scrim} ${r.scrim}`} />
        <P.Viewport className={`${d.sheetView} ${c}`}>
          <P.Popup className={`${theme} ${d.sheet} ${r.sheet} ${p.sheet} ${c}`}>
            <header className={r.head}>
              {!center && <div className={d.grab} aria-hidden />}
              <P.Title className={d.sheetTitle}>{title}</P.Title>
              <P.Close className={r.close} aria-label={`Close ${title}`}><X size={20} aria-hidden /></P.Close>
            </header>
            <div className={`${r.body} ${p.body}`} data-base-ui-swipe-ignore="">{children}</div>
            {foot && <footer className={`${r.footer} ${p.foot}`} data-base-ui-swipe-ignore="">{foot}</footer>}
          </P.Popup>
        </P.Viewport>
      </P.Portal>
    </P.Root>
  );
}

/** A note that matters: a warning (amber) or information (grey). With children, the title opens to show them. */
export function LiveNotice({ tone = "info", title, children, action }: { tone?: "info" | "warning"; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const Icon = tone === "warning" ? Warning : Info;
  return (
    <div className={p.notice} data-tone={tone}>
      <Icon className={p.noticeIcon} size={18} weight={tone === "warning" ? "fill" : "regular"} aria-hidden />
      {children ? (
        <details className={p.noticeMore}>
          <summary>{title}<CaretDown size={14} aria-hidden /></summary>
          <div>{children}</div>
        </details>
      ) : <p className={p.noticeTitle}>{title}</p>}
      {action && <span className={p.noticeAction}>{action}</span>}
    </div>
  );
}

/** The approved buttons and small parts, for markup outside the approved screens' own components. */
export const pill = { main: `${d.pill} ${d.cta}`, quiet: p.quiet };
export const ui = { ghost: d.ghost, iconBtn: d.iconBtn, connect: d.connect, card: d.card, line: p.line };

/** While an account loads: the shapes of the cards to come, still (nothing waits on an animation). */
export function LiveSkeleton() {
  return <div className={p.skeleton} aria-busy="true" aria-label="Loading your account">{[132, 300, 220].map((h) => <span key={h} style={{ height: h }} />)}</div>;
}
