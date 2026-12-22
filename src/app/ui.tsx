"use client";

// Shared interactive parts. Libraries follow Emil Kowalski's /pick-ui-library list (from the user's X bookmarks):
// Base UI for tooltips and popovers, Sonner for toasts, NumberFlow for figures. Icons are Phosphor.
import { Popover } from "@base-ui/react/popover";
import { Tooltip } from "@base-ui/react/tooltip";
import NumberFlow from "@number-flow/react";
import { Toaster as SonnerToaster, toast } from "sonner";
import { Info as InfoIcon } from "@phosphor-icons/react";

export { toast };

/** One toaster for the page: bottom centre, our own styles, polite announcements. */
export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-center"
      gap={8}
      mobileOffset={{ bottom: "calc(84px + env(safe-area-inset-bottom))" }}
      toastOptions={{
        unstyled: true,
        classNames: { toast: "toast", title: "toast-title", description: "toast-desc", actionButton: "toast-action", icon: "toast-icon" },
      }}
    />
  );
}

/** Copy text and confirm it with a toast, unless the button pressed says so itself (`quiet`). */
export async function copy(text: string, what: string, quiet = false) {
  try {
    await navigator.clipboard.writeText(text);
    if (!quiet) toast(`${what} copied`);
    return true;
  } catch {
    toast(`Unable to copy the ${what.toLowerCase()}. Select it and copy it by hand.`);
    return false;
  }
}

/** A figure that rolls to its new value (NumberFlow keeps still under reduced motion). */
export function Money({ value, currency, digits = 2 }: { value: number; currency?: boolean; digits?: number }) {
  return (
    <NumberFlow
      value={value}
      locales="en-US"
      format={currency ? { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits } : { minimumFractionDigits: digits, maximumFractionDigits: digits }}
    />
  );
}

/** A token's logo: the 11 stock icons from Coinbase's token list, USDC's, and Base's blue square. */
export function TokenIcon({ ticker, size = 24 }: { ticker: string; size?: number }) {
  if (ticker === "BASE") return <span className="token base-mark" style={{ width: size, height: size }} aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element -- 96px static files; the image optimiser adds nothing here
  return <img className="token" src={`/tokens/${ticker}.png`} width={size} height={size} alt="" loading="lazy" decoding="async" />;
}

/** A short label that appears on hover or keyboard focus. The trigger keeps its own accessible name. */
export function Tip({ label, children }: { label: React.ReactNode; children: React.ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={8} className="pop-pos">
          <Tooltip.Popup className="tip">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export const TipProvider = ({ children }: { children: React.ReactNode }) => <Tooltip.Provider delay={150}>{children}</Tooltip.Provider>;

/** A small "what is this?" button that opens a short definition. */
export function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="info" aria-label={label}>
        <InfoIcon size={16} aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} className="pop-pos">
          <Popover.Popup className="pop">{children}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}


export type Step = { label: string; detail?: React.ReactNode; state: "done" | "doing" | "skipped"; link?: string };

/** Links into the app carry the page's ?basket= (an index followed on the landing page), so the rule opens with it. */
export function toApp(e: React.MouseEvent) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || !location.search) return;
  e.preventDefault();
  location.assign(`/app${location.search}`);
}

/** An error whose message is ours and safe to show as written: a server refusal or a plain reason. */
export class Said extends Error {}

/** What to say when a wallet step fails: our own words when we have them, never a raw wallet or network error. */
export function walletError(e: unknown): string {
  if (e instanceof Said) return e.message;
  const code = (e as { code?: number } | null)?.code, text = e instanceof Error ? e.message : "";
  return code === 4001 || /reject|denied|cancel|closed/i.test(text) ? "Cancelled. Nothing changed." : "Your wallet did not answer. Try again.";
}

// In-app browsers (X, Telegram, Instagram, Facebook…) cannot open Base Account's passkey window, so a wallet cannot
// connect there. Nest says so and opens the same page in the phone's own browser instead.
export const inApp = () => {
  const ua = navigator.userAgent;
  if (/CoinbaseWallet|CoinbaseBrowser|BaseApp|\bBase\//i.test(ua) || "ethereum" in window) return false; // a wallet's own browser connects fine
  return /\bwv\b|Twitter|FBA[NV]|Instagram|Telegram|Line\/|LinkedInApp|TikTok|musical_ly/i.test(ua);
};
export const openOutside = async () => {
  const ua = navigator.userAgent, page = `${location.host}${location.pathname === "/" ? "/app" : location.pathname}${location.search}`;
  await copy(`https://${page}`, "Link"); // if the phone refuses the hand-off, the link is ready to paste
  // Android: name Chrome itself; in-app browsers often find no handler for a bare https intent.
  location.href = /Android/i.test(ua) ? `intent://${page}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.android.chrome;end`
    : /iPhone|iPad|iPod/i.test(ua) ? `x-safari-https://${page}` : `https://${page}`;
};
/** The phone's own browser, by name. */
export const phoneBrowser = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "Safari" : /Android/i.test(navigator.userAgent) ? "Chrome" : null;
