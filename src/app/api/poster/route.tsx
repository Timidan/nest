import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { isAddress } from "viem";
import { BASE_D, REED_D, RIM_D } from "../../mark-animation";
import { getDb } from "@/lib/db";
import { giftState } from "@/lib/gift";
import { WEIGHT_DEFAULT } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";

// The poster a gift's opener saves and shares: they claimed USDC and their rule turned it into stock tokens, with
// their own picks; then what Nest is, how to start, how many boxes are left, the site. No amount: boxes stay a surprise.
// ?account= fills in that wallet's rule; without it, a sample mix.
export const dynamic = "force-dynamic";
const PAPER = "#fcf9f2", INK = "#1f1b14", MUTED = "#6b6350", OLIVE = "#5b6b2e", LINE = "#b8ae99", SURFACE = "#f6f1e6", BLUE = "#0000ff";
const STEPS = ["Make a Nest wallet with a passkey", "Set your rule: keep, invest, a weekly limit", "Connect Telegram", "Open your gift box"];
const nameOf = (t: string) => (STOCKS.find((s) => s.ticker === t)?.name ?? t).replace(/,? (Inc\.?|Corporation|PBC|Corp\.?)$/i, "");
const png = async (t: string) => `data:image/png;base64,${(await readFile(join(process.cwd(), "public/tokens", `${t}.png`))).toString("base64")}`;

export async function GET(req: Request) {
  const a = new URL(req.url).searchParams.get("account")?.toLowerCase();
  const rule = a && isAddress(a) ? (getDb().prepare("SELECT keep_bps, stocks, weights FROM rules WHERE account = ?").get(a) as { keep_bps: number; stocks: string; weights: string | null } | undefined) : undefined;
  const picks = rule ? (JSON.parse(rule.stocks) as string[]).slice(0, 4) : ["NVDA", "ANT"];
  const w = JSON.parse(rule?.weights ?? "{}") as Record<string, number>, total = picks.reduce((t, x) => t + (w[x] ?? WEIGHT_DEFAULT), 0);
  const invest = rule ? 100 - rule.keep_bps / 100 : 25;
  const [usdc, ...logos] = await Promise.all([png("USDC"), ...picks.map(png)]);
  const { left, open } = giftState();
  const font = (n: number) => readFile(join(process.cwd(), "src/app/api/poster/fonts", `SchibstedGrotesk-${n}.ttf`));
  const [regular, bold] = await Promise.all([font(500), font(800)]);
  // Rays around the open box: short strokes in ink and olive, the box's own colours.
  const rays = Array.from({ length: 14 }, (_, i) => {
    const t = (Math.PI * (i + 0.5)) / 14 + Math.PI, r1 = 118, r2 = i % 2 ? 150 : 168;
    return { x1: 160 + Math.cos(t) * r1, y1: 150 + Math.sin(t) * r1 * 0.9, x2: 160 + Math.cos(t) * r2, y2: 150 + Math.sin(t) * r2 * 0.9, c: i % 3 ? INK : OLIVE };
  });
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: PAPER, color: INK, padding: "64px 72px", fontFamily: "Schibsted", fontWeight: 500 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <svg width="72" height="72" viewBox="0 0 100 100">
              <path d={BASE_D} fill={INK} />
              <path d={REED_D} fill={OLIVE} stroke={PAPER} strokeWidth="6" />
              <path d={RIM_D} fill={INK} stroke={PAPER} strokeWidth="3" />
            </svg>
            <div style={{ fontSize: 50, fontWeight: 800 }}>Nest</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 30, color: MUTED }}>
            <div style={{ width: 26, height: 26, background: BLUE }} />
            Base mainnet
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 44, fontSize: 92, lineHeight: 1.0, letterSpacing: -3, fontWeight: 800 }}>
          <div>I just claimed USDC</div>
          <div>from Nest.</div>
          <div style={{ color: OLIVE }}>It turned into stocks.</div>
        </div>

        {/* The moment: the open box, the USDC, and the stock tokens it became. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 40, padding: "28px 36px", border: `2px solid ${LINE}`, background: SURFACE }}>
          <svg width="320" height="240" viewBox="0 0 320 240">
            {rays.map((r, i) => <line key={i} x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke={r.c} strokeWidth="6" strokeLinecap="round" />)}
            <g transform="translate(64 40) rotate(-14 30 80)">
              <rect x="30" y="64" width="176" height="40" rx="4" fill={PAPER} stroke={INK} strokeWidth="6" />
              <rect x="108" y="64" width="20" height="40" fill={OLIVE} stroke={INK} strokeWidth="6" />
            </g>
            <rect x="104" y="140" width="152" height="92" rx="4" fill={PAPER} stroke={INK} strokeWidth="6" />
            <rect x="170" y="140" width="20" height="92" fill={OLIVE} stroke={INK} strokeWidth="6" />
          </svg>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og */}
              <img src={usdc} width={84} height={84} alt="" style={{ borderRadius: 42 }} />
              <svg width="110" height="40" viewBox="0 0 110 40"><path d="M4 20 H94 M80 6 L98 20 L80 34" fill="none" stroke={OLIVE} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <div style={{ display: "flex" }}>
                {logos.map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og
                  <img key={picks[i]} src={src} width={84} height={84} alt="" style={{ borderRadius: 42, marginLeft: i ? -18 : 0, border: `4px solid ${SURFACE}` }} />
                ))}
              </div>
            </div>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 800 }}>{invest}% went straight into</div>
            <div style={{ display: "flex", fontSize: 30, color: MUTED, maxWidth: 460 }}>{picks.map((p) => `${nameOf(p)} ${Math.round(((w[p] ?? WEIGHT_DEFAULT) / total) * 100)}%`).join(", ")}</div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 40 }}>
          <div style={{ display: "flex", fontSize: 36, fontWeight: 800 }}>{open ? `${left} gift boxes of USDC left. Get yours:` : "Get paid in USDC. Invest a share by your rule."}</div>
          {(open ? STEPS : STEPS.slice(0, 2)).map((s, i) => (
            <div key={s} style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 30 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 46, height: 46, borderRadius: 23, background: INK, color: PAPER, fontSize: 24, fontWeight: 800 }}>{i + 1}</div>
              {s}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: "auto", gap: 18 }}>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 800, color: BLUE, letterSpacing: -2 }}>nest.timidan.xyz</div>
          <div style={{ display: "flex", fontSize: 19, color: MUTED, paddingTop: 16, borderTop: `1px solid ${LINE}` }}>One gift per person. Not available in the US. Stock tokens are issued by Coinbase and give no shareholder rights. Not investment advice.</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1350, fonts: [{ name: "Schibsted", data: regular, weight: 500 }, { name: "Schibsted", data: bold, weight: 800 }] },
  );
}
