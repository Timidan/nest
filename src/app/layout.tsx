import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import "./globals.css";
import { Pwa } from "./pwa";
import { Splash } from "./splash";

// One family for every role: prose, labels, buttons and figures (figures with tabular digits, set in the stylesheet).
const sans = Onest({ subsets: ["latin"], variable: "--f-sans" });

// The share card (opengraph-image.tsx) and icon (icon.svg) are picked up from this folder; this names where they live.
const description = "Get paid in USDC to a wallet you own on Base. A share of every payment buys tokenized US stocks, by your rule.";
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://nest.timidan.xyz"),
  title: "Nest: your pay invests itself",
  description,
  openGraph: { title: "Nest: your pay lands here and invests itself", description, siteName: "Nest", type: "website" },
  twitter: { card: "summary_large_image" },
  appleWebApp: { capable: true, title: "Nest", statusBarStyle: "default" }, // on an iPhone: Share, then Add to Home Screen
};

// The browser's own bar takes the page's paper colour in either theme.
// viewport-fit=cover lets the phone bars at the bottom pad themselves past the home indicator (env(safe-area-inset-bottom)).
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f0f2f7" }, { media: "(prefers-color-scheme: dark)", color: "#080e1b" }] };

// Light or dark, set before the first paint so a dark page never flashes light: the visitor's choice (the header's
// button), else their system setting.
const THEME = `try{var t=localStorage.getItem("nest.theme");document.documentElement.dataset.theme=t==="dark"||t==="light"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}catch(e){}`;

// The logo opening as a preloader, the first time /app opens on this device (from the home screen, or in a browser):
// marks the page before it paints so the app stays covered until <Splash> plays (splash.tsx). <Splash> calls it again
// on a move into /app without a page load.
const SPLASH = `window.nestSplash=function(){try{if(location.pathname!=="/app"||matchMedia("(prefers-reduced-motion: reduce)").matches)return;var k="nest.opened."+(matchMedia("(display-mode: standalone)").matches||navigator.standalone?"home":"web");if(localStorage.getItem(k))return;localStorage.setItem(k,"1");document.documentElement.dataset.splash=""}catch(e){}};nestSplash()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME + ";" + SPLASH }} /></head>
      <body><Splash />{children}<Pwa /></body>
    </html>
  );
}
