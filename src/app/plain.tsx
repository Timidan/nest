"use client";

// Nest's plain pages (a pay link, terms, offline, not found) in the approved frame: the header, the ground, one
// column for the page's own card, and the site foot.
import { LiveFrame, pill } from "./design/directions/parts";
import { SiteFooter } from "./account";
import p from "./plain.module.css";

export function Plain({ open = false, read = false, children }: { open?: boolean; read?: boolean; children: React.ReactNode }) {
  return (
    <LiveFrame header={{ nav: <></>, right: open ? <a className={pill.quiet} href="/">Open Nest</a> : <></> }}>
      <main className={p.main} data-read={read || undefined} id="content" tabIndex={-1}>{children}</main>
      <div className={p.foot}><SiteFooter /></div>
    </LiveFrame>
  );
}

/** Loads the page again, for when the connection is back. */
export function Reload({ className }: { className?: string }) {
  return <button type="button" className={className} onClick={() => location.reload()}>Try again</button>;
}
