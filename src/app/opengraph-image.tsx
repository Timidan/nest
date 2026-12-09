import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { BASE_D, REED_D, RIM_D } from "./mark-animation";

// The card a Nest link shows when it is posted on X, Telegram or anywhere else. Built once, at build time.
export const alt = "Nest: your pay lands in your own wallet and invests itself";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PAPER = "#fcf9f2", INK = "#1f1b14", MUTED = "#6b6350", OLIVE = "#5b6b2e", LINE = "#b8ae99";
const SHOWN = ["USDC", "NVDA", "ANT", "AAPL", "TSLA", "MSFT", "GOOGL", "SPCX"];

export default async function Image() {
  const logos = await Promise.all(SHOWN.map(async (t) => `data:image/png;base64,${(await readFile(join(process.cwd(), "public/tokens", `${t}.png`))).toString("base64")}`));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: PAPER, color: INK, padding: "64px 72px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <svg width="76" height="76" viewBox="0 0 100 100">
              <path d={BASE_D} fill={INK} />
              <path d={REED_D} fill={OLIVE} stroke={PAPER} strokeWidth="6" />
              <path d={RIM_D} fill={INK} stroke={PAPER} strokeWidth="3" />
            </svg>
            <div style={{ fontSize: 52, fontWeight: 700 }}>Nest</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 26, color: MUTED }}>
            <div style={{ width: 22, height: 22, background: "#0000ff" }} />
            on Base
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 88, lineHeight: 1.04, letterSpacing: -3, fontWeight: 700, maxWidth: 980 }}>Your pay lands here and invests itself.</div>
          <div style={{ fontSize: 32, lineHeight: 1.3, color: MUTED, maxWidth: 900 }}>Get paid in USDC to a wallet you own. A share of every payment buys tokenized US stocks.</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, paddingTop: 28, borderTop: `1px solid ${LINE}` }}>
          {logos.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og, not shipped as markup
            <img key={SHOWN[i]} src={src} width={52} height={52} alt="" style={{ borderRadius: 26 }} />
          ))}
        </div>
      </div>
    ),
    size,
  );
}
