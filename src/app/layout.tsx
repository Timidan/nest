import type { Metadata, Viewport } from "next";
import { Azeret_Mono, Chivo_Mono, Martian_Mono, Schibsted_Grotesk, Space_Mono } from "next/font/google";
import "./globals.css";

// Type roles: a sans for prose, Space Mono for labels, buttons and figures, and Martian Mono for big numbers.
// Azeret and Chivo are the other two figure faces the design gallery can switch to; they are not preloaded.
const sans = Schibsted_Grotesk({ subsets: ["latin"], variable: "--f-sans" });
const mono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--f-mono" });
const martian = Martian_Mono({ subsets: ["latin"], variable: "--f-martian" });
const azeret = Azeret_Mono({ subsets: ["latin"], variable: "--f-azeret", preload: false });
const chivo = Chivo_Mono({ subsets: ["latin"], variable: "--f-chivo", preload: false });

// The share card (opengraph-image.tsx) and icon (icon.svg) are picked up from this folder; this names where they live.
const description = "Get paid in USDC to a wallet you own on Base. A share of every payment buys tokenized US stocks, by your rule.";
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://nest.timidan.xyz"),
  title: "Nest: your pay invests itself",
  description,
  openGraph: { title: "Nest: your pay lands here and invests itself", description, siteName: "Nest", type: "website" },
  twitter: { card: "summary_large_image" },
};

// The browser's own bar takes the page's paper colour in either theme.
// viewport-fit=cover lets the phone bars at the bottom pad themselves past the home indicator (env(safe-area-inset-bottom)).
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#fcf9f2" }, { media: "(prefers-color-scheme: dark)", color: "#15130f" }] };

// Light or dark, set before the first paint so a dark page never flashes light: the visitor's choice (the header's
// button), else their system setting.
const THEME = `try{var t=localStorage.getItem("nest.theme");document.documentElement.dataset.theme=t==="dark"||t==="light"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const fonts = [sans, mono, martian, azeret, chivo].map((f) => f.variable).join(" ");
  return (
    <html lang="en" className={fonts} data-variant="olive" data-figures="martian" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body>{children}</body>
    </html>
  );
}
