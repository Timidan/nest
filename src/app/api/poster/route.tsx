import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { isAddress } from "viem";
import { BASE_D, REED_D, RIM_D } from "../../mark-animation";
import { getDb } from "@/lib/db";
import { WEIGHT_DEFAULT } from "@/lib/rules";

// The poster a gift's opener saves and shares: they claimed USDC and their rule turned it into stock tokens (their own
// picks and split, read from their saved rule with ?account=; a sample mix without it), every egg drawn with the
// opened ones faded, four steps as pictures, and the site. No gift amount: eggs stay a surprise.
export const dynamic = "force-dynamic";
const PAPER = "#fcf9f2", INK = "#1f1b14", MUTED = "#6b6350", OLIVE = "#5b6b2e", LINE = "#b8ae99", SURFACE = "#f6f1e6", BLUE = "#0000ff", FADED = "#d8d0bf";
const png = async (t: string) => `data:image/png;base64,${(await readFile(join(process.cwd(), "public/tokens", `${t}.png`))).toString("base64")}`;

const EGG = "M50 5C65 5 76 28 76 43C76 58 64 66 50 66C36 66 24 58 24 43C24 28 35 5 50 5Z", SHELL = "#f4ecd9";
/** A small egg: whole ones cream with olive specks; cracked ones faded and open at the top. */
const Box = ({ size, opened }: { size: number; opened?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 100 100">
    {opened ? <path d="M24 43C24 58 36 66 50 66C64 66 76 58 76 43L70 38L64 44L57 37L50 44L43 37L36 44L30 38Z" fill="none" stroke={FADED} strokeWidth="6" strokeLinejoin="round" />
      : <><path d={EGG} fill={SHELL} stroke={INK} strokeWidth="6" /><circle cx="40" cy="30" r="5" fill={OLIVE} /><circle cx="60" cy="48" r="4" fill={OLIVE} /></>}
  </svg>
);

export async function GET(req: Request) {
  const db = getDb();
  const q = new URL(req.url).searchParams, a = q.get("account")?.toLowerCase();
  const rule = a && isAddress(a) ? (db.prepare("SELECT keep_bps, stocks, weights FROM rules WHERE account = ?").get(a) as { keep_bps: number; stocks: string; weights: string | null } | undefined) : undefined;
  const picks = rule ? (JSON.parse(rule.stocks) as string[]).slice(0, 4) : ["NVDA", "ANT"];
  const w = JSON.parse(rule?.weights ?? "{}") as Record<string, number>, total = picks.reduce((t, x) => t + (w[x] ?? WEIGHT_DEFAULT), 0);
  const invest = rule ? 100 - rule.keep_bps / 100 : 25;
  const boxes = db.prepare("SELECT status FROM gift_boxes ORDER BY n").all() as { status: string }[];
  const left = boxes.filter((b) => b.status === "sealed").length;
  // The opener's own box (?n=), once it is open: what they claimed.
  const claimed = (db.prepare("SELECT amount FROM gift_boxes WHERE n = ? AND status != 'sealed'").get(Number(q.get("n") ?? 0)) as { amount: number } | undefined)?.amount;
  const got = claimed ? claimed / 1e6 : null;
  const [usdc, telegram, ...logos] = await Promise.all([png("USDC"), png("TELEGRAM"), ...picks.map(png)]);
  const font = (n: number) => readFile(join(process.cwd(), "src/app/api/poster/fonts", `SchibstedGrotesk-${n}.ttf`));
  const [regular, bold] = await Promise.all([font(500), font(800)]);
  const mark = (s: number) => (
    <svg width={s} height={s} viewBox="0 0 100 100">
      <path d={BASE_D} fill={INK} />
      <path d={REED_D} fill={OLIVE} stroke={PAPER} strokeWidth="6" />
      <path d={RIM_D} fill={INK} stroke={PAPER} strokeWidth="3" />
    </svg>
  );
  const steps = [
    { label: "Wallet", icon: mark(64) },
    { label: "Rule", icon: <svg width="64" height="64" viewBox="0 0 64 64"><path d="M10 18h44M10 32h44M10 46h44" stroke={INK} strokeWidth="5" strokeLinecap="round" /><circle cx="22" cy="18" r="7" fill={PAPER} stroke={INK} strokeWidth="5" /><circle cx="42" cy="32" r="7" fill={OLIVE} stroke={INK} strokeWidth="5" /><circle cx="28" cy="46" r="7" fill={PAPER} stroke={INK} strokeWidth="5" /></svg> },
    // eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og
    { label: "Telegram", icon: <img src={telegram} width={64} height={64} alt="" style={{ borderRadius: 32 }} /> },
    { label: "Crack", icon: <Box size={64} /> },
  ];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: PAPER, color: INK, padding: "60px 72px", fontFamily: "Schibsted", fontWeight: 500 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>{mark(68)}<div style={{ fontSize: 48, fontWeight: 800 }}>Nest</div></div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 30, color: MUTED }}><div style={{ width: 26, height: 26, background: BLUE }} />Base mainnet</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 36, fontSize: 88, lineHeight: 1.0, letterSpacing: -3, fontWeight: 800 }}>
          <div>I cracked an egg</div>
          <div>for my nest.</div>
          <div style={{ color: OLIVE }}>My rule turns it into stocks.</div>
        </div>

        {/* The moment: the cracked egg, then USDC becoming the opener's own picks, with their split. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 34, padding: "18px 32px", border: `2px solid ${LINE}`, background: SURFACE }}>
          <svg width="300" height="220" viewBox="0 0 300 220">
            {/* The egg cracked in the nest: rays, the top shell flying off, shards, and the USDC that was inside. */}
            {Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * Math.PI * 2; return <line key={i} x1={150 + Math.cos(t) * 74} y1={74 + Math.sin(t) * 62} x2={150 + Math.cos(t) * (i % 2 ? 90 : 102)} y2={74 + Math.sin(t) * (i % 2 ? 76 : 86)} stroke={i % 3 ? INK : OLIVE} strokeWidth={i % 3 ? 4 : 6} strokeLinecap="round" />; })}
            <g transform="translate(46 30) scale(2.08)">
              <path d={BASE_D} fill={INK} />
              <path d="M24 43C24 58 36 66 50 66C64 66 76 58 76 43L70 38L64 44L57 37L50 44L43 37L36 44L30 38Z" fill={SHELL} stroke={INK} strokeWidth="2.6" strokeLinejoin="round" />
              <circle cx="38" cy="54" r="2" fill={OLIVE} />
              <path d={RIM_D} fill={INK} />
            </g>
            <g transform="translate(222 4) rotate(28 30 20)"><path d="M6 34C6 18 18 4 30 4C42 4 54 18 54 34L47 29L40 35L33 28L26 35L19 28L12 34Z" fill={SHELL} stroke={INK} strokeWidth="4" strokeLinejoin="round" /></g>
            <path d="M62 30l10-6l5 11z" fill={SHELL} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
            <path d="M74 112l9-3l1 10z" fill={SHELL} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
            <path d="M226 104l8 2l-5 8z" fill={SHELL} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
            <circle cx="150" cy="70" r="36" fill={PAPER} stroke={INK} strokeWidth="5" />
            <image href={usdc} x="118" y="38" width="64" height="64" />
          </svg>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og */}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
              <img src={usdc} width={92} height={92} alt="" style={{ borderRadius: 46 }} />
              <div style={{ fontSize: 26, fontWeight: 800 }}>{got ? `$${got.toFixed(2)}` : "USDC"}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              <div style={{ fontSize: 40, fontWeight: 800, color: OLIVE }}>{got ? `$${((got * invest) / 100).toFixed(2)}` : `${invest}%`}</div>
              <svg width="96" height="30" viewBox="0 0 96 30"><path d="M4 15 H82 M68 4 L86 15 L68 26" fill="none" stroke={OLIVE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            {logos.map((src, i) => (
              <div key={picks[i]} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og */}
                <img src={src} width={picks.length > 2 ? 70 : 92} height={picks.length > 2 ? 70 : 92} alt="" style={{ borderRadius: 46 }} />
                <div style={{ fontSize: 24, color: MUTED }}>{`${Math.round(((w[picks[i]] ?? WEIGHT_DEFAULT) / total) * 100)}%`}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Every egg: the cracked ones faded. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 34 }}>
          <div style={{ display: "flex", flexWrap: "wrap", width: 640, gap: 4 }}>
            {(boxes.length ? boxes : Array.from({ length: 30 }, () => ({ status: "sealed" }))).map((b, i) => <Box key={i} size={38} opened={b.status !== "sealed"} />)}
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ fontSize: 96, fontWeight: 800, lineHeight: 1, letterSpacing: -3 }}>{String(boxes.length ? left : 30)}</div>
            <div style={{ fontSize: 30, color: MUTED }}>{`of ${boxes.length || 30} eggs left`}</div>
          </div>
        </div>

        {/* How to start, as pictures. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 34 }}>
          {steps.map((s, i) => (
            <div key={s.label} style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                {s.icon}
                <div style={{ fontSize: 26, fontWeight: 800 }}>{s.label}</div>
              </div>
              {i < steps.length - 1 && <svg width="44" height="24" viewBox="0 0 44 24"><path d="M2 12 H36 M28 4 L38 12 L28 20" fill="none" stroke={LINE} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: "auto", gap: 16 }}>
          <div style={{ display: "flex", fontSize: 80, fontWeight: 800, color: BLUE, letterSpacing: -2 }}>nest.timidan.xyz</div>
          <div style={{ display: "flex", fontSize: 19, color: MUTED, paddingTop: 14, borderTop: `1px solid ${LINE}` }}>One gift per person. Not available in the US. Stock tokens are issued by Coinbase and give no shareholder rights. Not investment advice.</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1350, fonts: [{ name: "Schibsted", data: regular, weight: 500 }, { name: "Schibsted", data: bold, weight: 800 }] },
  );
}

// Text in one node per div: the image renderer needs display flex on any div with two children.
