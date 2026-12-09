import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { BASE_D, REED_D, RIM_D } from "../../mark-animation";
import { giftState } from "@/lib/gift";

// The poster a gift's opener saves and shares: what Nest is, how to start, how many gift boxes are left, the site.
// No amount on it: boxes stay a surprise.
export const dynamic = "force-dynamic";
const PAPER = "#fcf9f2", INK = "#1f1b14", MUTED = "#6b6350", OLIVE = "#5b6b2e", LINE = "#b8ae99", BLUE = "#0000ff";
const SHOWN = ["USDC", "NVDA", "ANT", "AAPL", "TSLA", "MSFT", "GOOGL"];
const STEPS = ["Make a Nest wallet with a passkey", "Set your rule: keep, invest, a weekly limit", "Connect Telegram", "Open your gift box"];

export async function GET() {
  const logos = await Promise.all(SHOWN.map(async (t) => `data:image/png;base64,${(await readFile(join(process.cwd(), "public/tokens", `${t}.png`))).toString("base64")}`));
  const { left, open } = giftState();
  const font = (w: number) => readFile(join(process.cwd(), "src/app/api/poster/fonts", `SchibstedGrotesk-${w}.ttf`));
  const [regular, bold] = await Promise.all([font(500), font(800)]);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: PAPER, color: INK, padding: "72px 76px", fontFamily: "Schibsted", fontWeight: 500 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <svg width="80" height="80" viewBox="0 0 100 100">
              <path d={BASE_D} fill={INK} />
              <path d={REED_D} fill={OLIVE} stroke={PAPER} strokeWidth="6" />
              <path d={RIM_D} fill={INK} stroke={PAPER} strokeWidth="3" />
            </svg>
            <div style={{ fontSize: 56, fontWeight: 800 }}>Nest</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 30, color: MUTED }}>
            <div style={{ width: 26, height: 26, background: BLUE }} />
            Base mainnet
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 34, color: OLIVE, fontWeight: 800 }}>I opened a Nest gift box.</div>
          <div style={{ fontSize: 96, lineHeight: 1.02, letterSpacing: -3, fontWeight: 800 }}>Your pay lands here and invests itself.</div>
          <div style={{ fontSize: 36, lineHeight: 1.3, color: MUTED }}>Get paid in USDC to a wallet you own on Base. One rule turns a share of every payment into stock tokens.</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, padding: "34px 36px", border: `2px solid ${LINE}`, background: "#f6f1e6" }}>
          <div style={{ fontSize: 34, fontWeight: 800 }}>{open ? `${left} gift boxes of USDC left. Get yours:` : "Start with Nest:"}</div>
          {STEPS.slice(0, open ? 4 : 2).map((s, i) => (
            <div key={s} style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 32 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 50, height: 50, borderRadius: 25, background: INK, color: PAPER, fontSize: 26, fontWeight: 800 }}>{i + 1}</div>
              {s}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: 64, fontWeight: 800, color: BLUE, letterSpacing: -1 }}>nest.timidan.xyz</div>
            <div style={{ display: "flex", gap: 8 }}>
              {logos.map((src, i) => (
                // eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og, not shipped as markup
                <img key={SHOWN[i]} src={src} width={48} height={48} alt="" style={{ borderRadius: 24 }} />
              ))}
            </div>
          </div>
          <div style={{ fontSize: 20, color: MUTED, paddingTop: 18, borderTop: `1px solid ${LINE}` }}>One gift per person. Not available in the US. Stock tokens are issued by Coinbase and give no shareholder rights. Not investment advice.</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1350, fonts: [{ name: "Schibsted", data: regular, weight: 500 }, { name: "Schibsted", data: bold, weight: 800 }] },
  );
}
