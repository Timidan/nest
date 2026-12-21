"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Onest } from "next/font/google";
import { ArrowClockwise, Check, DownloadSimple, Plus } from "@phosphor-icons/react";
import { RAMPS, type Hue } from "./palette";
import p from "./palette.module.css";
import { BEATS, BEATS_LONG, BLUE, INK, Lockup, LockupOpening, lockupSvg, MARK, MarkSymbol, markSvg, type MarkSpec, type Tone } from "./marks";
import { Logo, Seg } from "./shared";
import sh from "./shared.module.css";
import s from "./system.module.css";

// Nest's brand guidelines, as a page with chapters. One idea runs through all of it: a payment arrives and splits in
// two, a part that stays and a part that goes to work. The mark draws that split, and every chapter, background and
// screen is drawn from the mark.
const sans = Onest({ subsets: ["latin"], variable: "--d-sans" });
const PAPER = RAMPS.neutral[100], WHITE = "#ffffff";

/** A background is the mark enlarged until it leaves the frame, in one of four gradings. */
const GRADES = {
  blue: { bg: BLUE, kept: RAMPS.blue[700], invested: RAMPS.green[400], ink: WHITE },
  dusk: { bg: INK, kept: RAMPS.blue[900], invested: RAMPS.green[400], ink: WHITE },
  paper: { bg: RAMPS.blue[100], kept: RAMPS.blue[200], invested: RAMPS.green[300], ink: INK },
  leaf: { bg: RAMPS.green[800], kept: RAMPS.green[700], invested: RAMPS.green[300], ink: WHITE },
} as const;
type Grade = keyof typeof GRADES;

const CHAPTERS = [
  ["intro", "Introduction", "blue", [["the-idea", "The idea"], ["stand-for", "What we stand for"]]],
  ["logo", "Logo", "dusk", [["construction", "Construction"], ["motion", "Motion"], ["logos", "Logos"], ["sizes", "Sizes"], ["in-use", "In use"], ["misuse", "Misuse"]]],
  ["colour", "Colour", "paper", [["palette", "Palette"], ["proportion", "Proportion"], ["pairs", "Accessible pairs"], ["roles", "Roles"]]],
  ["type", "Type", "blue", [["typeface", "Typeface"], ["scale", "Scale"], ["figures", "Figures"]]],
  ["backgrounds", "Backgrounds", "leaf", [["principles", "Principles"], ["grades", "Gradings"], ["pay-field", "Pay field"]]],
  ["product", "Product", "paper", [["parts", "Parts"], ["screens", "Screens"]]],
  ["voice", "Voice", "dusk", [["key-lines", "Key lines"], ["say-this", "Say this, not that"]]],
  ["applications", "Applications", "blue", [["app-icon", "App icon"], ["share-card", "Share card"], ["poster", "Poster"]]],
  ["downloads", "Downloads", "paper", [["logo-files", "Logo files"], ["tokens", "Colour tokens"]]],
] as const;
type Ch = (typeof CHAPTERS)[number][0];

function Crop({ mark, grade, bold, window }: { mark: MarkSpec; grade: Grade; bold?: boolean; window?: string }) {
  const g = GRADES[grade];
  return (
    <svg className={s.crop} viewBox={window ?? mark.crop ?? "28 10 64 40"} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <path d={mark.kept} fill={bold ? BLUE : g.kept} /><path d={mark.invested} fill={g.invested} />
    </svg>
  );
}

function Hero({ mark, grade, title, line, cover }: { mark: MarkSpec; grade: Grade; title: string; line: string; cover?: boolean }) {
  const g = GRADES[grade];
  return (
    <header className={s.hero} data-cover={cover || undefined} style={{ background: g.bg, color: g.ink }}>
      <Crop mark={mark} grade={grade} />
      {cover && <div className={s.coverTop}><Lockup height={30} tone="onBlue" /></div>}
      <div className={s.heroText}><h1 data-long={title.length > 8 || undefined}>{title}</h1><p>{line}</p></div>
    </header>
  );
}

function Sec({ id, title, note, children }: { id: string; title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className={s.sec} aria-labelledby={`${id}-h`}>
      <div className={s.secHead}><h2 id={`${id}-h`}>{title}</h2>{note && <p>{note}</p>}</div>
      {children}
    </section>
  );
}

/** A label and a large line, divided by hairlines: principles, key lines, rules. */
function Rows({ rows }: { rows: [string, React.ReactNode, React.ReactNode?][] }) {
  return <dl className={s.rows}>{rows.map(([k, v, sub]) => <div key={k}><dt>{k}</dt><dd>{v}{sub && <small>{sub}</small>}</dd></div>)}</dl>;
}

/** One bar per payment, as tall as the payment, cut where the rule cut it. The account's own history as a texture. */
function PayField({ on }: { on: "zone" | "page" }) {
  const bars = Array.from({ length: 56 }, (_, i) => { const r = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; return { h: 26 + r * 70, keep: i < 14 ? 0.9 : i < 40 ? 0.8 : 0.7 }; });
  return (
    <svg className={s.field} data-on={on} viewBox="0 0 560 104" preserveAspectRatio="xMidYMax slice" aria-hidden>
      {bars.map((b, i) => { const inv = Math.max(b.h * (1 - b.keep), 6), kept = b.h - inv - 3; return <g key={i}><rect x={i * 10 + 2} y={(104 - kept).toFixed(2)} width="6" height={kept.toFixed(2)} rx="3" className={s.fKept} /><rect x={i * 10 + 2} y={(104 - b.h).toFixed(2)} width="6" height={inv.toFixed(2)} rx="3" className={s.fInv} /></g>; })}
    </svg>
  );
}

const cap = (k: string) => k[0].toUpperCase() + k.slice(1);
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");
const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const inkOn = (hex: string) => (contrast(INK, hex) > contrast(WHITE, hex) ? INK : WHITE); // whichever words read better on this colour

// ───────────────────────────────────────────────────────────── Logo
function Construction({ mark }: { mark: MarkSpec }) {
  const [on, setOn] = useState({ geometry: true, grid: false, clearspace: false });
  const shape = useRef<SVGGElement>(null), [box, setBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => { const b = shape.current!.getBBox(); setBox({ x: b.x, y: b.y, width: b.width, height: b.height }); }, [mark]);
  const c = mark.clearspace;
  // the drawing is as large as its construction lines need: circles and axes usually run past the mark itself
  let x0 = -8, y0 = -8, x1 = 108, y1 = 108;
  for (const g of mark.guides) {
    const [a, b, e, f] = g.el === "circle" ? [g.cx - g.r, g.cy - g.r, g.cx + g.r, g.cy + g.r] : g.el === "line" ? [Math.min(g.x1, g.x2), Math.min(g.y1, g.y2), Math.max(g.x1, g.x2), Math.max(g.y1, g.y2)] : [g.x, g.y, g.x + g.width, g.y + g.height];
    x0 = Math.min(x0, a - 4); y0 = Math.min(y0, b - 4); x1 = Math.max(x1, e + 4); y1 = Math.max(y1, f + 4);
  }
  const lines = (from: number, to: number) => Array.from({ length: Math.floor(to / 12) - Math.ceil(from / 12) + 1 }, (_, i) => (Math.ceil(from / 12) + i) * 12 + 8);
  return (
    <div className={s.panel}>
      <div className={sh.seg} role="group" aria-label="Layers">
        {(["geometry", "grid", "clearspace"] as const).map((k) => <button key={k} type="button" aria-pressed={on[k]} onClick={() => setOn({ ...on, [k]: !on[k] })}>{cap(k)}</button>)}
      </div>
      <svg className={s.construct} viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} role="img" aria-label={`How the ${mark.name} mark is constructed`}>
        {on.grid && <g className={s.cGrid}>{lines(x0 - 8, x1 - 8).map((x) => <line key={`x${x}`} x1={x} y1={y0} x2={x} y2={y1} />)}{lines(y0 - 8, y1 - 8).map((y) => <line key={`y${y}`} x1={x0} y1={y} x2={x1} y2={y} />)}</g>}
        <g ref={shape} className={s.cFill} data-plain={!on.geometry || undefined}><path d={mark.kept} /><path d={mark.invested} /></g>
        {on.geometry && <g className={s.cGuides} key={mark.slug}>{mark.guides.map((g, i) => g.el === "circle" ? <circle key={i} cx={g.cx} cy={g.cy} r={g.r} pathLength="1" /> : g.el === "line" ? <line key={i} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} pathLength="1" /> : <rect key={i} x={g.x} y={g.y} width={g.width} height={g.height} pathLength="1" />)}</g>}
        {on.clearspace && box && <rect className={s.cClear} x={box.x - c} y={box.y - c} width={box.width + 2 * c} height={box.height + 2 * c} />}
      </svg>
    </div>
  );
}

const LOGO_FILES: [string, "lockup" | "symbol" | "icon", Tone, string][] = [
  ["Lockup, colour", "lockup", "colour", WHITE], ["Lockup, on blue", "lockup", "onBlue", BLUE], ["Lockup, white", "lockup", "white", INK], ["Lockup, ink", "lockup", "ink", PAPER],
  ["Symbol, colour", "symbol", "colour", WHITE], ["Symbol, white", "symbol", "white", BLUE], ["Symbol, ink", "symbol", "ink", PAPER], ["App icon", "icon", "white", BLUE],
];
function LogoTiles({ download }: { download?: boolean }) {
  return (
    <div className={s.tiles}>
      {LOGO_FILES.map(([name, kind, tone, bg]) => (
        <figure key={name}>
          <div style={{ background: kind === "icon" ? PAPER : bg }} data-edge={bg === WHITE || undefined}>
            {kind === "lockup" ? <Lockup height={44} tone={tone} /> : kind === "symbol" ? <MarkSymbol tight size={84} tone={tone} /> : <span className={s.appIcon} style={{ width: 96, height: 96 }}><MarkSymbol tight size={62} tone="white" /></span>}
          </div>
          <figcaption>{name}{download && <a href={kind === "lockup" ? lockupSvg(tone) : markSvg(tone, kind === "icon" ? { fill: BLUE } : undefined)} download={`nest-${name.toLowerCase().replace(/[, ]+/g, "-")}.svg`}><DownloadSimple size={15} aria-hidden />SVG</a>}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/** The two openings, each with its beats. The short one plays once when the chapter is opened. */
function Motion() {
  const [long, setLong] = useState(false), [play, setPlay] = useState(0);
  useEffect(() => { const q = new URLSearchParams(location.search).get("opening"); if (q === "long") setLong(true); const t = setTimeout(() => setPlay(1), 500); return () => clearTimeout(t); }, []);
  return (
    <div className={s.motion}>
      <div className={s.stage}>
        <LockupOpening height={long ? 128 : 96} play={play} long={long} />
        <div className={s.stageBar}>
          <Seg label="Which opening" value={long ? "long" : "short"} onChange={(v) => { setLong(v === "long"); setPlay((n) => n + 1); }} options={[["short", "Short"], ["long", "Long, the stocks pour in"]]} />
          <button type="button" className={s.second} onClick={() => setPlay((n) => n + 1)}><ArrowClockwise size={16} aria-hidden />Replay</button>
        </div>
      </div>
      <Rows rows={(long ? BEATS_LONG : BEATS).map(([name, when, what]) => [name, what, when])} />
    </div>
  );
}

function LogoChapter({ mark }: { mark: MarkSpec }) {
  return (
    <>
      <Hero mark={mark} grade="dusk" title="Logo" line={mark.idea} />
      <Sec id="construction" title="Construction" note={<>{mark.rule} The corner it sets aside is exactly a fifth of the whole. Switch the layers on and off to see how it is drawn.</>}><Construction mark={mark} /></Sec>
      <Sec id="motion" title="Motion" note="The mark does once what the product does: a payment lands, the rule cuts it, the smaller piece goes to work. The short opening takes a second. The long one is for where the mark has room, such as the screen an installed app opens on: the stocks pour in first. In a header only the corner lifts off and settles, once per visit, and the name never leaves. With motion turned off the finished lockup is simply there."><Motion /></Sec>
      <Sec id="logos" title="Logos" note="The symbol alone wherever space is tight or the name is already on screen. The lockup everywhere else."><LogoTiles /></Sec>
      <Sec id="sizes" title="Sizes" note={`Never smaller than ${mark.minSize} px. Leave clear space of ${mark.clearspace} units of its 100 on every side.`}>
        <div className={s.sizes}>
          {[16, 24, 32, 64, 160].map((px) => <figure key={px}><MarkSymbol size={px} /><figcaption>{px} px</figcaption></figure>)}
          {[16, 32].map((px) => <figure key={`i${px}`}><span className={s.appIcon} style={{ width: px, height: px, borderRadius: px * 0.24 }}><MarkSymbol tight size={px * 0.66} tone="white" /></span><figcaption>Tile, {px} px</figcaption></figure>)}
        </div>
      </Sec>
      <Sec id="in-use" title="In use" note="In the app the lockup sits top left, alone. Beside Base's square and other marks it keeps its own shape.">
        <div className={s.uses}>
          <div className={s.strip}><Lockup height={24} /><button type="button" className={s.primary}><Plus size={16} weight="bold" aria-hidden />Add money</button></div>
          <div className={s.beside}><Logo t="BASE" size={44} /><MarkSymbol size={52} /><Logo t="USDC" size={44} /><Logo t="NVDA" size={44} /></div>
        </div>
      </Sec>
      <Sec id="misuse" title="Misuse">
        <div className={s.misuse}>
          <figure><svg viewBox={mark.viewBox} width="96" height="96" aria-hidden><g fill="none" stroke={INK} strokeWidth="2"><path d={mark.kept} /><path d={mark.invested} /></g></svg><figcaption>Do not outline it</figcaption></figure>
          <figure><svg viewBox={mark.viewBox} width="140" height="70" preserveAspectRatio="none" aria-hidden><path d={mark.kept} fill={BLUE} /><path d={mark.invested} fill={RAMPS.green[500]} /></svg><figcaption>Do not stretch it</figcaption></figure>
          <figure><svg viewBox={mark.viewBox} width="96" height="96" aria-hidden><path d={mark.kept} fill={RAMPS.red[500]} /><path d={mark.invested} fill={RAMPS.amber[400]} /></svg><figcaption>Do not recolour it</figcaption></figure>
          <figure><MarkSymbol size={96} className={s.tilt} /><figcaption>Do not tilt it</figcaption></figure>
        </div>
      </Sec>
    </>
  );
}

// ───────────────────────────────────────────────────────────── Colour
const PALETTE: [string, string, string, Hue | null][] = [
  ["Blue", BLUE, "Money that stayed, and every button you press. Base's own blue.", "blue"],
  ["Ink", INK, "Figures and words.", "neutral"],
  ["Green", RAMPS.green[500], "Money that went to work.", "green"],
  ["Paper", PAPER, "The ground every screen sits on.", "neutral"],
  ["White", WHITE, "Cards and sheets.", null],
];
const PAIRS: [string, string, string][] = [
  ["Ink on paper", INK, PAPER], ["Ink on white", INK, WHITE], ["Second ink on paper", RAMPS.neutral[700], PAPER], ["Third ink on white", RAMPS.neutral[600], WHITE],
  ["White on blue", WHITE, BLUE], ["Blue on white", BLUE, WHITE], ["Green words on white", RAMPS.green[700], WHITE], ["Amber words on white", RAMPS.amber[700], WHITE],
  ["Red words on white", RAMPS.red[600], WHITE], ["White on ink", WHITE, INK], ["Green on ink", RAMPS.green[400], INK],
];
const ROLES: [string, string, string][] = [
  ["Arriving", "neutral-600", "A payment on its way: plain ink, no colour yet"],
  ["Kept", "blue-600", "Cash that stayed in the account"],
  ["Invested", "green-500", "The share that bought stock: bars, rings, the mark"],
  ["Gain", "green-700", "Green words on white"],
  ["Investing", "amber-700", "Still happening"],
  ["Refused", "red-600", "A loss, or something that did not go through"],
  ["Action", "blue-600", "One filled button per screen"],
  ["Line", "neutral-200", "Dividers and the selector track"],
];
const SHARE = [["Paper", PAPER, 56], ["White", WHITE, 26], ["Ink", INK, 10], ["Blue", BLUE, 6], ["Green", RAMPS.green[500], 2]] as const;

function ColourChapter({ mark }: { mark: MarkSpec }) {
  const [open, setOpen] = useState<Hue | null>("blue");
  return (
    <>
      <Hero mark={mark} grade="paper" title="Colour" line="Blue is money that stayed. Green is money that went to work. Everything else is paper and ink." />
      <Sec id="palette" title="Palette" note="A payment reads from ink, to blue, to green as it arrives, is kept and is invested. Open a colour for its full scale.">
        <div className={s.palette}>
          {PALETTE.map(([name, hex, job, hue]) => (
            <button key={name} type="button" disabled={!hue} aria-expanded={hue ? open === hue : undefined} onClick={() => hue && setOpen(open === hue ? null : hue)} style={{ background: hex, color: inkOn(hex) }} data-edge={hex === WHITE || undefined}>
              <b>{name}</b><span>{job}</span><code>{hex}<br />RGB {rgb(hex)}</code>
            </button>
          ))}
        </div>
        {open && <ol className={s.ramp} aria-label={`${cap(open)} scale`}>{Object.entries(RAMPS[open]).map(([step, hex]) => <li key={step} style={{ background: hex, color: inkOn(hex) }}><b>{step}</b><span>{hex.slice(1)}</span></li>)}</ol>}
      </Sec>
      <Sec id="proportion" title="Proportion" note="On a product screen paper and ink do most of the work, and green stays small so it always means invested. Covers and posters are where the mark's colours run large.">
        <div className={s.share}>{SHARE.map(([name, hex, n]) => <span key={name} style={{ flexGrow: n, background: hex, color: inkOn(hex) }} data-edge={hex === WHITE || undefined}>{n > 5 && name}</span>)}</div>
      </Sec>
      <Sec id="pairs" title="Accessible pairs" note="Every pairing of words and ground the product uses, with its contrast. Body text needs 4.5 to 1.">
        <ul className={s.pairs}>{PAIRS.map(([name, fg, bg]) => { const c = contrast(fg, bg); return <li key={name}><span style={{ background: bg, color: fg }} data-edge={bg === WHITE || undefined}>$1,200.00</span><b>{name}</b><span>{c.toFixed(1)} to 1 · {c >= 7 ? "AAA" : c >= 4.5 ? "AA" : "Large text only"}</span></li>; })}</ul>
      </Sec>
      <Sec id="roles" title="Roles">
        <ul className={s.roles}>{ROLES.map(([role, token, job]) => { const [hue, step] = token.split("-"); return <li key={role}><i style={{ background: (RAMPS[hue as Hue] as Record<string, string>)[step] }} /><b>{role}</b><code>{token}</code><span>{job}</span></li>; })}</ul>
      </Sec>
    </>
  );
}

// ───────────────────────────────────────────────────────────── Type
const SCALE: [string, string, string][] = [["Figure", "54 / 700", "$3,640.00"], ["Headline", "40 / 750", "Your pay invests itself"], ["Title", "16 / 650", "Latest payment"], ["Body", "15 / 400", "Part of every payment buys the stocks you pick."], ["Label", "13 / 600", "Invested this week"]];
const AMOUNTS = [["Kora Studio", "1,500.00", "300.00"], ["Halden & Voss", "820.00", "164.00"], ["Aiyede Films", "12,400.00", "200.00"], ["Refund", "36.50", "7.30"]];

function TypeChapter({ mark }: { mark: MarkSpec }) {
  return (
    <>
      <Hero mark={mark} grade="blue" title="Type" line="One family, Onest. Heavy and tight for figures, regular and open for reading." />
      <Sec id="typeface" title="Typeface" note="Onest, one variable font. 400 for reading, 500 to 650 for labels and titles, 700 and 750 for figures and headlines. Free, from Google Fonts.">
        <div className={s.faces}>
          <div className={s.aa}><span>Aa</span><p>Headlines at minus 4% tracking, text at 0. Figures are tabular wherever amounts line up.</p></div>
          <div className={s.glyphs}><p>ABCDEFGHIJKLM<br />NOPQRSTUVWXYZ<br />abcdefghijklm<br />nopqrstuvwxyz<br />$1,250.00 0123456789</p><p><span style={{ fontWeight: 400 }}>Regular</span><span style={{ fontWeight: 500 }}>Medium</span><span style={{ fontWeight: 600 }}>Semibold</span><span style={{ fontWeight: 700 }}>Bold</span></p></div>
        </div>
      </Sec>
      <Sec id="scale" title="Scale" note="Five sizes with wide steps between them. The figure is the largest thing on any screen because it is what people came to read.">
        <ul className={s.scale}>{SCALE.map(([role, spec, sample]) => <li key={role} data-role={role}><span><b>{role}</b>{spec}</span><p>{sample}</p></li>)}</ul>
      </Sec>
      <Sec id="figures" title="Figures" note="Amounts sit in columns of equal-width digits, right aligned, always with cents.">
        <table className={s.figures}><thead><tr><th scope="col">From</th><th scope="col">Arrived</th><th scope="col">Invested</th></tr></thead><tbody>{AMOUNTS.map(([who, a, b]) => <tr key={who}><th scope="row">{who}</th><td>${a}</td><td>${b}</td></tr>)}</tbody></table>
      </Sec>
    </>
  );
}

// ───────────────────────────────────────────────────────────── chapters without their own state
function Intro({ mark }: { mark: MarkSpec }) {
  return (
    <>
      <Hero cover mark={mark} grade="blue" title="Brand guidelines" line="Logo, colour, type, backgrounds and voice for Nest, where your pay invests itself." />
      <Sec id="the-idea" title="The idea" note="One payment, two parts. Every part of this system is a way of drawing that split.">
        <div className={s.idea}>
          <p><Logo t="USDC" size={22} />$1,500.00 from Kora Studio</p>
          <div className={s.ideaBar} aria-hidden><i style={{ flexGrow: 80 }} /><b style={{ flexGrow: 20 }} /></div>
          <dl><div><dt>Kept</dt><dd>$1,200.00</dd></div><div><dt>Invested</dt><dd>$300.00</dd></div></dl>
        </div>
      </Sec>
      <Sec id="stand-for" title="What we stand for">
        <Rows rows={[["Set once", "You write the rule one time. Every payment after that follows it."], ["Yours", "The cash and the stock sit in your own account. You can sell or change the rule at any time."], ["Bounded", "A weekly limit caps what the rule can invest, and you choose it."]]} />
      </Sec>
    </>
  );
}

function Backgrounds({ mark }: { mark: MarkSpec }) {
  return (
    <>
      <Hero mark={mark} grade="leaf" title="Backgrounds" line="Every background is the mark, or the account's own history. Nothing is borrowed from anywhere else." />
      <Sec id="principles" title="Principles">
        <Rows rows={[["The mark, enlarged", "Scale it until it leaves the frame, and keep the gap between its two parts in view."], ["Once per screen", "A background sits behind one thing: the balance, a cover, a card. It is never a repeating fill."], ["Words on the larger part", "Words sit on the kept part, never on the green. Behind a figure, as on the balance, both parts drop to tones of the ground."], ["Nothing borrowed", "No people, no coins, no charts, no stock pictures."]]} />
      </Sec>
      <Sec id="grades" title="Gradings" note="The same crop in four gradings. Blue for the account, dusk for night and covers, paper behind pages, leaf where the subject is what was invested.">
        <div className={s.grades}>{(Object.keys(GRADES) as Grade[]).map((g) => <figure key={g}><div style={{ background: GRADES[g].bg }}><Crop mark={mark} grade={g} /></div><figcaption>{cap(g)}</figcaption></figure>)}</div>
      </Sec>
      <Sec id="pay-field" title="Pay field" note="One bar per payment, as tall as the payment, cut where the rule cut it. It is the account's own history, so no two accounts have the same one.">
        <div className={s.fields}>
          <div className={s.fieldZone}><div><span>Total</span><b>$7,480.00</b></div><PayField on="zone" /></div>
          <div className={s.fieldPage}><PayField on="page" /></div>
        </div>
      </Sec>
    </>
  );
}

/**
 * A card you choose. Its corner is cut around its check by the same sweep as the mark's cut: a rounded step whose
 * radius is the check's half-width plus the gap, so the cut scales with the check. Where a browser cannot round a
 * polygon the card keeps a plain corner and the check sits inside it.
 */
function Choice({ t, name, sub, on }: { t: string; name: string; sub: string; on?: boolean }) {
  return (
    <label className={s.choice}>
      <input type="checkbox" defaultChecked={on} />
      <span className={s.choiceCard}><Logo t={t} size={34} /><b>{name}</b><small>{sub}</small></span>
      <span className={s.choiceCheck} aria-hidden><Check size={15} weight="bold" /></span>
    </label>
  );
}

function Product({ mark }: { mark: MarkSpec }) {
  return (
    <>
      <Hero mark={mark} grade="paper" title="Product" line="White cards on paper, one blue button per screen, and green only where money was invested." />
      <Sec id="parts" title="Parts" note="Anything you press is a full pill. A choice between views sits in one grey track. A state is a word in its colour. A card you choose is cut at its corner around its check, by the same sweep as the mark's cut.">
        <div className={s.parts}>
          <button type="button" className={s.primary}><Plus size={18} weight="bold" aria-hidden />Add money</button>
          <button type="button" className={s.second}>Send</button>
          <Seg label="Example selector" value="a" onChange={() => {}} options={[["a", "Public"], ["b", "Private"]]} />
          <span className={s.split} aria-hidden><i style={{ flexGrow: 80 }} /><b style={{ flexGrow: 7 }} /><b style={{ flexGrow: 6 }} /><b style={{ flexGrow: 4 }} /><b style={{ flexGrow: 3 }} /></span>
          <span className={s.words}><i data-state="Invested"><Check size={14} weight="bold" aria-hidden />Invested</i><i data-state="Investing">Investing</i><i>Kept</i></span>
          <span className={s.chips}><Logo t="NVDA" size={32} /><Logo t="ANT" size={32} /><Logo t="MSFT" size={32} /><Logo t="USDC" size={32} /></span>
          <div className={s.choices}><Choice t="NVDA" name="Nvidia" sub="7% of each payment" on /><Choice t="MSFT" name="Microsoft" sub="4% of each payment" on /><Choice t="TSLA" name="Tesla" sub="Not in your rule" /></div>
        </div>
      </Sec>
      <Sec id="screens" title="Screens" note="The working screens, at phone size. They run: tap through them.">
        <div className={s.phones}>
          {([["setup", "Set up"], ["app", "Account"]] as const).map(([v, name]) => <figure key={v}><iframe title={`Nest, ${name}`} src={`/design/directions?bare#0-${v}`} loading="lazy" /><figcaption>{name}</figcaption></figure>)}
        </div>
      </Sec>
    </>
  );
}

function Voice({ mark }: { mark: MarkSpec }) {
  return (
    <>
      <Hero mark={mark} grade="dusk" title="Voice" line="A friend who is good with money, telling you exactly what happened to yours." />
      <Sec id="key-lines" title="Key lines" note="The words that appear most often. Use them as written.">
        <Rows rows={[["Tagline", "Your pay invests itself."], ["Headline", "Your pay lands here and invests itself."], ["Alert", "Kora Studio paid you $1,500. $1,200 kept, $300 invested."], ["Nothing yet", "No pay yet. Share your pay link."]]} />
      </Sec>
      <Sec id="say-this" title="Say this, not that">
        <Rows rows={[
          ["Plain, never hype", "$300 bought Nvidia, Anthropic, Microsoft and Google.", "Not: your wealth journey just levelled up."],
          ["Exact, never vague", "$164.00 invested on 12 December, 9:41.", "Not: some of your funds were allocated recently."],
          ["In your hands, never pushy", "You can change the rule or sell at any time.", "Not: don't miss out, raise your share today."],
        ]} />
      </Sec>
    </>
  );
}

function Applications({ mark }: { mark: MarkSpec }) {
  return (
    <>
      <Hero mark={mark} grade="blue" title="Applications" line="A large mark, plenty of room and one line." />
      <Sec id="app-icon" title="App icon" note="White on blue, on a phone's home screen and as the account's picture in Telegram.">
        <div className={s.icons}>
          {[120, 76, 48].map((px) => <span key={px} className={s.appIcon} style={{ width: px, height: px, borderRadius: px * 0.235 }}><MarkSymbol tight size={px * 0.64} tone="white" /></span>)}
          <span className={s.appIcon} style={{ width: 76, height: 76, borderRadius: "50%" }}><MarkSymbol tight size={44} tone="white" /></span>
          <span className={s.appIcon} style={{ width: 76, height: 76, borderRadius: "50%", background: INK }}><MarkSymbol tight size={44} tone="onDark" /></span>
        </div>
      </Sec>
      <Sec id="share-card" title="Share card" note="What a link to Nest shows in a chat or a feed.">
        <div className={s.card} style={{ background: BLUE }}><Crop mark={mark} grade="blue" /><span className={s.cardLogo}><Lockup height={34} tone="onBlue" /></span><p>Your pay invests itself.</p><span>nest.timidan.xyz</span></div>
      </Sec>
      <Sec id="poster" title="Poster" note="At this size the mark does the talking. The gap between its two parts is the picture.">
        <div className={s.posters}>
          <div style={{ background: INK, color: WHITE }}><Crop mark={mark} grade="dusk" bold /><p>Your pay<br />invests itself.</p><Lockup height={22} tone="onDark" /></div>
          <div style={{ background: WHITE, color: INK }}><span className={s.posterMark}><MarkSymbol size="100%" /></span><p>Set the rule once.</p><Lockup height={22} /></div>
        </div>
      </Sec>
    </>
  );
}

function Downloads({ mark }: { mark: MarkSpec }) {
  const css = Object.entries(RAMPS).flatMap(([hue, r]) => Object.entries(r).map(([step, hex]) => `--${hue}-${step}: ${hex};`)).join("\n");
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Hero mark={mark} grade="paper" title="Downloads" line="Every file is drawn from the same geometry, so what you copy is exact." />
      <Sec id="logo-files" title="Logo files" note="SVG for screens and print. The letters are outlined, so no file needs the font."><LogoTiles download /></Sec>
      <Sec id="tokens" title="Colour tokens" note="The five scales as CSS variables.">
        <div className={s.tokens}>
          <button type="button" className={s.second} onClick={() => navigator.clipboard.writeText(css).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
          <pre>{css}</pre>
        </div>
      </Sec>
    </>
  );
}

export function BrandPortal() {
  const mark = MARK;
  const [ch, setCh] = useState<Ch>("intro");
  useEffect(() => { const q = new URLSearchParams(location.search).get("ch"); if (q && CHAPTERS.some((c) => c[0] === q)) setCh(q as Ch); }, []);
  useEffect(() => { // ?ch=logo&at=motion opens at a section, a moment after the gallery has put the page at its top
    const at = new URLSearchParams(location.search).get("at"); if (!at) return;
    const t = setTimeout(() => document.getElementById(at)?.scrollIntoView({ block: "center" }), 120);
    return () => clearTimeout(t);
  }, [ch]);
  const open = (id: Ch) => { setCh(id); scrollTo({ top: 0 }); };
  return (
    <div className={`${s.portal} ${p.ramps} ${sans.variable}`}>
      <div className={s.frame}>
        <aside className={s.side}>
          <div className={s.sideHead}><span className={s.appIcon} style={{ width: 36, height: 36, borderRadius: 9 }}><MarkSymbol tight size={23} tone="white" /></span><p><b>Nest</b><span>Brand guidelines</span></p></div>
          <nav aria-label="Chapters">
            {CHAPTERS.map(([id, name, grade, subs]) => (
              <div key={id}>
                <button type="button" aria-current={ch === id ? "page" : undefined} onClick={() => open(id)}><i style={{ background: GRADES[grade].bg }}><Crop mark={mark} grade={grade} /></i>{name}</button>
                {ch === id && <ul>{subs.map(([sid, sname]) => <li key={sid}><button type="button" onClick={() => document.getElementById(sid)?.scrollIntoView({ block: "start", behavior: "smooth" })}>{sname}</button></li>)}</ul>}
              </div>
            ))}
          </nav>
          <p className={s.sideFoot}>Version 0.2 · December 2026</p>
        </aside>
        <main className={s.content} key={ch}>
          {ch === "intro" && <Intro mark={mark} />}
          {ch === "logo" && <LogoChapter mark={mark} />}
          {ch === "colour" && <ColourChapter mark={mark} />}
          {ch === "type" && <TypeChapter mark={mark} />}
          {ch === "backgrounds" && <Backgrounds mark={mark} />}
          {ch === "product" && <Product mark={mark} />}
          {ch === "voice" && <Voice mark={mark} />}
          {ch === "applications" && <Applications mark={mark} />}
          {ch === "downloads" && <Downloads mark={mark} />}
        </main>
      </div>
    </div>
  );
}
