"use client";

// Shared interactive parts. Libraries follow Emil Kowalski's /pick-ui-library list (from the user's X bookmarks):
// Base UI for accessible overlays, tooltips and meters, Sonner for toasts, NumberFlow for figures. Icons are Phosphor.
import { useState } from "react";
import { Collapsible } from "@base-ui/react/collapsible";
import { Drawer } from "@base-ui/react/drawer";
import { Meter as BaseMeter } from "@base-ui/react/meter";
import { Popover } from "@base-ui/react/popover";
import { Tooltip } from "@base-ui/react/tooltip";
import NumberFlow from "@number-flow/react";
import { Toaster as SonnerToaster, toast } from "sonner";
import { ArrowSquareOut, CaretDown, Check, CheckCircle, CircleNotch, Copy, Info as InfoIcon, MinusCircle, Warning, X } from "@phosphor-icons/react";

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

/** Copy text and confirm it with a toast. */
export async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast(`Unable to copy the ${what.toLowerCase()}. Select it and copy it by hand.`);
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

/** A USDC amount: the logo, then the number. No "$": it is USDC, not a dollar price. `value` is in whole USDC. */
export function Usdc({ value, size = 16 }: { value: number; size?: number }) {
  return <span className="usdc"><TokenIcon ticker="USDC" size={size} />{value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}<span className="sr-only"> USDC</span></span>;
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

/** Murmur's Address: shortened, copied on click, full value on hover. */
export function Address({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="chip address"
      onClick={async () => { await copy(value, "Address"); setCopied(true); setTimeout(() => setCopied(false), 1400); }}
      aria-label={`Copy address ${value}`}
      title={value}
    >
      {value.slice(0, 6)}…{value.slice(-4)}
      {copied ? <Check className="icon" size={16} aria-hidden /> : <Copy className="icon muted" size={16} aria-hidden />}
    </button>
  );
}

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

/**
 * A notice: one line that matters, with more behind a disclosure when there is more to say.
 * `warning` is for things that can cost money or access; `info` for the rest.
 */
export function Notice({ tone = "info", title, children, action }: { tone?: "info" | "warning"; title: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode }) {
  const Icon = tone === "warning" ? Warning : InfoIcon;
  if (!children) {
    return (
      <div className="notice" data-tone={tone} role="note">
        <Icon className="icon" size={18} aria-hidden />
        <span className="notice-title">{title}</span>
        {action}
      </div>
    );
  }
  return (
    <Collapsible.Root className="notice" data-tone={tone} role="note">
      <Icon className="icon" size={18} aria-hidden />
      <span className="notice-title">{title}</span>
      {action}
      <Collapsible.Trigger className="notice-more" aria-label={typeof title === "string" ? `Details: ${title}` : undefined}>
        Details <CaretDown className="icon caret" size={14} aria-hidden />
      </Collapsible.Trigger>
      <Collapsible.Panel className="notice-body">{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}

/** How much of a limit is used, as a bar with its own accessible value. */
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  return (
    <BaseMeter.Root className="meter" value={Math.min(value, max)} max={max || 1} aria-label={label}>
      <BaseMeter.Track className="meter-track">
        <BaseMeter.Indicator className="meter-fill" />
      </BaseMeter.Track>
    </BaseMeter.Root>
  );
}

/** A placeholder with the shape of what is loading, so the page does not jump when it arrives. */
export const Skeleton = ({ w = "100%", h = 16 }: { w?: number | string; h?: number }) => <span className="skeleton" style={{ width: w, height: h }} aria-hidden />;

/** A bottom sheet for details: swipe down, press Escape or use the close button to dismiss. */
export function Sheet({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: React.ReactNode; children: React.ReactNode }) {
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Backdrop className="backdrop" />
        <Drawer.Viewport className="sheet-viewport">
          <Drawer.Popup className="sheet">
            <div className="sheet-handle" aria-hidden />
            <div className="sheet-head">
              <Drawer.Title className="t-title">{title}</Drawer.Title>
              <Drawer.Close className="icon-btn" aria-label="Close">
                <X size={18} aria-hidden />
              </Drawer.Close>
            </div>
            {children}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

export type Step = { label: string; detail?: React.ReactNode; state: "done" | "doing" | "skipped"; link?: string };
const STEP_ICON = { done: CheckCircle, doing: CircleNotch, skipped: MinusCircle };

/** What happens to a payment, step by step, each with its transaction where there is one. */
export function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="steps">
      {steps.map((s) => {
        const Icon = STEP_ICON[s.state];
        return (
          <li key={s.label} data-state={s.state}>
            <Icon className={`icon${s.state === "doing" ? " spin" : ""}`} size={18} weight={s.state === "done" ? "fill" : "regular"} aria-hidden />
            <div>
              <span className="step-label">{s.label}</span>
              {s.detail && <div className="t-meta">{s.detail}</div>}
              {s.link && (
                <a className="link" href={s.link} target="_blank" rel="noopener noreferrer">
                  View on Basescan <ArrowSquareOut className="icon" size={14} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
                </a>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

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
