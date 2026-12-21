import type { MetadataRoute } from "next";

// Makes Nest installable as an app on a phone's home screen: it opens on the account, in its own window, without the
// browser's bars. Colours follow the live paper (the nest variant in globals.css); change them here when the look changes.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nest",
    short_name: "Nest",
    description: "Get paid in USDC to a wallet you own on Base. A share of every payment buys tokenized US stocks, by your rule.",
    id: "/app",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f0f2f7", // the phone's launch screen, then the logo opening on the same colour (splash.tsx)
    theme_color: "#f9fafd",
    categories: ["finance"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
