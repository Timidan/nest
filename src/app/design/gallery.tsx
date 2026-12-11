"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowSquareOut, CircleNotch, ClipboardText, Copy, Fingerprint, House, Pulse, ShareNetwork, SlidersHorizontal } from "@phosphor-icons/react";
import { Activity, BankrCard, Holdings, RulePanel, Seats, Summary, TimeAgo, TopBar, type Payment, type RuleDraft, type Selling } from "../account";
import { ModeMark } from "../brand";
import { Ground, type GroundKind } from "../ground";
import { Address, copy, Info, Notice, TipProvider, Toaster, toast } from "../ui";
import { PrivateLinks } from "../private-links";
import { GiftBox } from "../gift";

// The Nest design system as a live page: the signed-in home in Murmur's layout, every part working, then tokens.
// Figures are examples. Signing is simulated here; the real app hands it to the wallet.
type Variant = "olive" | "base" | "ink";
const VARIANTS: { id: Variant; name: string }[] = [
  { id: "olive", name: "Olive" },
  { id: "base", name: "Base blue" },
  { id: "ink", name: "Ink" },
];
type Figures = "martian" | "azeret" | "chivo";
const FIGURES: { id: Figures; name: string }[] = [
  { id: "martian", name: "Martian Mono" },
  { id: "azeret", name: "Azeret Mono" },
  { id: "chivo", name: "Chivo Mono" },
];
const GROUNDS: { id: GroundKind; name: string }[] = [
  { id: "contour", name: "Contour" },
  { id: "weave", name: "Weave" },
  { id: "flow", name: "Flow" },
  { id: "dapple", name: "Dapple" },
  { id: "none", name: "Plain" },
];
const NVDA_PRICE = 134.2; // from the 5 Dec simulation: 5 USDC bought 0.03725805 NVDAc
const WALLET = "0x2094e607a6df914b6c536a3c50d9cf79ac71bf6c";
const NVDAC_URL = "https://basescan.org/token/0xb20000000000000000000078ee7ce2fE4908108C"; // the real NVDAc token on Base
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

const T0 = Date.UTC(2026, 11, 5, 9, 0); // example times are fixed so server and browser render the same
const ago = (mins: number) => T0 - mins * 60_000;

// Top bar nav for the gallery: jumps to each part of the page and marks the one you are reading.
function GalleryNav() {
  const [here, setHere] = useState("content");
  useEffect(() => {
    const spy = () => {
      let found = "content";
      if (scrollY > 80) for (const id of ["rule", "activity"]) if ((document.getElementById(id)?.getBoundingClientRect().top ?? 1e9) < innerHeight * 0.35) found = id;
      setHere(found);
    };
    spy();
    addEventListener("scroll", spy, { passive: true });
    return () => removeEventListener("scroll", spy);
  }, []);
  const links = [["content", "Home", House], ["activity", "Activity", Pulse], ["rule", "Rule", SlidersHorizontal]] as const;
  return (
    <nav aria-label="Main">
      {links.map(([id, label, Icon]) => (
        <a key={id} href={`#${id}`} aria-current={here === id ? "location" : undefined} title={label}>
          <Icon className="icon" size={18} aria-hidden />
          <span className="label">{label}</span>
        </a>
      ))}
    </nav>
  );
}

const LANDED = { label: "Landed in your wallet", detail: "$250.00 from a pay link", state: "done" as const, link: NVDAC_URL };
const SPLIT = { label: "Split by your rule", detail: "Keep $200.00 · invest $50.00", state: "done" as const };
const EXAMPLE_PAYMENTS: Payment[] = [
  { id: "1", state: "investing", line: "$50.00 into 1 stock", tickers: ["NVDA"], at: ago(0), steps: [LANDED, SPLIT, { label: "Buying on Aerodrome", detail: "Checked against the Chainlink price first", state: "doing" }] },
  { id: "2", state: "invested", line: "$50.00 into 1 stock", tickers: ["NVDA"], at: ago(42), steps: [LANDED, SPLIT, { label: "Bought on Aerodrome", detail: "0.37258 NVDAc", state: "done", link: NVDAC_URL }, { label: "Stock in your wallet", state: "done" }] },
  { id: "bankr", state: "invested", agent: "bankr", line: "Bankr invested $1.46 into 1 stock", amount: 1_460_000, rest: "into 1 stock", tickers: ["ANT"], at: ago(5), steps: [{ label: "Bought by Bankr from its seat", detail: "0.01287 ANTc, with $1.46 of your USDC", state: "done" }, { label: "Stock in your wallet", state: "done" }] },
  { id: "3", state: "kept", line: "The price moved too far from the market price. Kept as USDC.", at: ago(180), note: "Nothing was spent. The whole payment is in your wallet as USDC.",
    steps: [{ ...LANDED, detail: "$100.00 from your own deposit" }, { label: "Not invested", detail: "The price moved more than 3%", state: "skipped" }] },
  { id: "4", state: "landed", line: "$100.00 from your own deposit", at: ago(182), steps: [{ ...LANDED, detail: "$100.00 from your own deposit" }] },
  { id: "5", state: "rebalanced", line: "Sold 0.45000 NVDAc, bought ANT, AAPL", amount: 59_520_000, rest: "from NVDA to ANT, AAPL", tickers: ["NVDA", "ANT", "AAPL"], at: ago(1440),
    steps: [{ label: "Sold what was over target", detail: "0.45000 NVDAc for $59.52", state: "done", link: NVDAC_URL }, { label: "Bought what was under", detail: "0.21004 ANTc, 0.12313 AAPLc", state: "done", link: NVDAC_URL }, { label: "Stock in your wallet", state: "done" }] },
];
const EXAMPLE_HOLDINGS = [
  { ticker: "NVDA", units: 2.1438, paid: 286.1, now: 287.4 },
  { ticker: "ANT", units: 0.812, paid: 120, now: 118.7 },
  { ticker: "AAPL", units: 0.2051, paid: 48, now: 48.95 },
];

// Sealed nests: locked (no rule yet), sealed, and cracking open; Replay runs the crack again.
function SealedNests() {
  const [n, setN] = useState(0), [open, setOpen] = useState(true);
  const replay = () => { setOpen(false); setN((x) => x + 1); window.setTimeout(() => setOpen(true), 400); };
  return (
    <div className="row" style={{ alignItems: "end", gap: 24 }}>
      <GiftBox locked size={96} />
      <GiftBox size={96} />
      <GiftBox key={n} open={open} size={96} />
      <button className="btn btn-secondary btn-s" onClick={replay}>Replay the crack</button>
    </div>
  );
}

// The pay-in choice with its icons.
function GalleryModes() {
  const [mode, setMode] = useState<"public" | "private">("private");
  const pick = (m: "public" | "private") => setMode(m);
  return (
    <div className="track" role="group" aria-label="How clients pay you">
      <button aria-pressed={mode === "public"} onClick={() => pick("public")}><ModeMark mode="public" />Public</button>
      <button aria-pressed={mode === "private"} onClick={() => pick("private")}><ModeMark mode="private" />Private</button>
    </div>
  );
}

// The integration cards; Telegram's connect is simulated (sign, then Open Telegram, then Connected once Start is pressed).
function GalleryLinks() {
  const [linked, setLinked] = useState(false);
  return (
    <div className="links-row">
      <Seats account={WALLET} skillUrl="https://github.com/Timidan/nest-skill/tree/main/nest" bankr sendTx={async () => { await new Promise((r) => setTimeout(r, 700)); }}
        telegram={{ linked, onConnect: async () => { await new Promise((r) => setTimeout(r, 700)); setTimeout(() => setLinked(true), 4000); return "https://t.me/"; }, onDisconnect: async () => setLinked(false) }} />
      <BankrCard skillUrl="https://github.com/Timidan/nest-skill/tree/main/nest" />
    </div>
  );
}

// Your stocks with a rule's targets, so the mix sheet opens; selling to rebalance is simulated: allow, rebalance now, stop.
function GalleryHoldings() {
  const [selling, setSelling] = useState<Selling>({ limits: [], cancelling: false, asked: false });
  const wait = () => new Promise((r) => window.setTimeout(r, 900));
  return (
    <Holdings rows={EXAMPLE_HOLDINGS} targets={{ NVDA: 0.4, ANT: 0.4, AAPL: 0.2 }} selling={selling}
      sell={{ account: "0xea42d3b1364c86daf72d42e9e049dd5c44974a2c", sign: async () => { await wait(); throw new Error("cancelled"); }, onSold: () => {} }} /* priced live on the team wallet; the gallery never signs */
      onSelling={async (what) => {
      await wait();
      if (what === "allow") { setSelling({ limits: EXAMPLE_HOLDINGS.map((h) => ({ ticker: h.ticker, units: h.units / 4, end: Date.now() + 90 * 86_400_000 })), cancelling: false, asked: false }); return "Nest may now sell NVDA, ANT, AAPL to rebalance."; }
      if (what === "now") { setSelling((x) => x && { ...x, asked: true }); return "Asked. Nest checks your mix within a few minutes."; }
      setSelling({ limits: [], cancelling: true, asked: false });
      window.setTimeout(() => setSelling({ limits: [], cancelling: false, asked: false }), 6000);
      return "Selling stopped. Nest cancels your limits on Base.";
    }} />
  );
}

// Activity, as the app shows it; the payment being invested finishes by itself, as a live one would.
function GalleryActivity() {
  const [rows, setRows] = useState(EXAMPLE_PAYMENTS);
  useEffect(() => {
    const t = window.setTimeout(() => {
      setRows((r) => r.map((p) => (p.id === "1" ? { ...EXAMPLE_PAYMENTS[1], id: "1", at: p.at } : p)));
      toast("Invested $50.00 in NVDAc");
    }, 6000);
    return () => window.clearTimeout(t);
  }, []);
  return <Activity rows={rows} />;
}

// The rule panel with signing simulated (the app signs for real with Base Account).
function GalleryRule() {
  const [saved, setSaved] = useState<RuleDraft | null>(null);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const [settleSeconds, setSettleSeconds] = useState<number | null>(null);
  useEffect(() => { fetch("/api/pulse").then((r) => r.json()).then((p) => setSettleSeconds(p.settleSeconds)).catch(() => {}); }, []);
  return (
    <RulePanel
      settleSeconds={settleSeconds}
      saved={saved}
      signedIn
      wallet={WALLET}
      onSignIn={async () => {}}
      onAllow={async (rule) => { await wait(1800); setSaved(rule); }}
      onTurnOff={async () => { await wait(800); setSaved(null); }}
    />
  );
}

function LastPayment() {
  const invested = 50, out = invested / NVDA_PRICE;
  return (
    <section className="panel" aria-labelledby="last-title">
      <div className="panel-head">
        <h2 className="t-title" id="last-title">Last payment</h2>
        <span className="t-meta"><TimeAgo at={ago(42)} /></span>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span className="t-stat-hero">250.00</span>
        <span className="t-meta">USDC</span>
      </div>
      <table className="table">
        <tbody>
          <tr><td className="muted">Kept</td><td className="r">200.00 USDC</td></tr>
          <tr><td className="muted">Invested</td><td className="r invested">{out.toFixed(5)} NVDAc</td></tr>
          <tr><td className="muted">Price paid</td><td className="r">${NVDA_PRICE.toFixed(2)}</td></tr>
          <tr>
            <td className="muted">
              <span className="with-info">Market price<Info label="What is the market price?">Chainlink&rsquo;s price for NVDA when Nest bought. You paid $0.26 (0.19%) above it.</Info></span>
            </td>
            <td className="r">$133.94</td>
          </tr>
        </tbody>
      </table>
      <a className="link" href={NVDAC_URL} target="_blank" rel="noopener noreferrer">
        View NVDAc on Basescan <ArrowSquareOut className="icon" size={16} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
      </a>
    </section>
  );
}

function Parts() {
  const [signingIn, setSigningIn] = useState(false);
  const [investing, setInvesting] = useState(false);
  const investTimer = useRef<number | undefined>(undefined);
  const [amount, setAmount] = useState("250.00");
  const [to, setTo] = useState("0x12ab");
  const [errors, setErrors] = useState<{ amount?: string; to?: string }>({});
  const amountRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const payLink = () => `${location.origin}/pay/${WALLET}`;

  const signIn = () => {
    setSigningIn(true);
    window.setTimeout(() => { setSigningIn(false); toast(`Signed in as ${short(WALLET)}`); }, 1200);
  };
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: "Pay me with Nest", url: payLink() }); } catch { /* closed the share sheet */ }
    } else copy(payLink(), "Pay link");
  };
  const investNow = () => {
    setInvesting(true);
    investTimer.current = window.setTimeout(() => { setInvesting(false); toast("Invested $50.00 in NVDAc"); }, 3000);
  };
  const cancel = () => {
    window.clearTimeout(investTimer.current);
    setInvesting(false);
    toast("Cancelled. Nothing was spent.");
  };
  const paste = async () => {
    try { setTo((await navigator.clipboard.readText()).trim()); setErrors((e) => ({ ...e, to: undefined })); }
    catch { toast("Unable to read the clipboard. Paste into the field instead."); }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount.replace(/,/g, ""));
    const next = {
      amount: n > 0 ? undefined : "Enter an amount above $0.00.",
      to: /^0x[0-9a-fA-F]{40}$/.test(to) ? undefined : "Paste the full address: 0x followed by 40 characters.",
    };
    setErrors(next);
    if (next.amount) amountRef.current?.focus();
    else if (next.to) toRef.current?.focus();
    else toast(`Ready to send ${usd(n)} to ${short(to)}`);
  };

  return (
    <section className="panel" aria-labelledby="parts-title">
      <div className="panel-head">
        <h2 className="t-title" id="parts-title">Parts and states</h2>
      </div>
      <SealedNests />
      <div className="row">
        <button className="btn btn-primary" onClick={signIn} disabled={signingIn} data-loading={signingIn}>
          {signingIn ? <CircleNotch className="icon spin" size={18} weight="bold" aria-hidden /> : <Fingerprint className="icon" size={18} weight="bold" aria-hidden />}
          Sign in with a passkey
        </button>
        <button className="btn btn-secondary" onClick={share}><ShareNetwork className="icon" size={18} weight="bold" aria-hidden />Share pay link</button>
        <button className="btn btn-primary" onClick={investNow} disabled={investing} data-loading={investing}>
          {investing ? <><CircleNotch className="icon spin" size={18} weight="bold" aria-hidden />Investing…</> : "Invest now"}
        </button>
        <button className="btn btn-quiet" onClick={cancel} disabled={!investing}>Cancel</button>
      </div>
      <div className="row">
        <button className="btn btn-primary" disabled>Allow up to $20 a week</button>
        <span className="t-body-sm">Disabled until you pick at least one stock.</span>
      </div>

      <form className="form-grid" noValidate onSubmit={submit}>
        <div className="field">
          <label className="t-label" htmlFor="amt">Amount</label>
          <input
            id="amt" ref={amountRef} inputMode="decimal" autoComplete="off" value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onBlur={() => { const n = Number(amount.replace(/,/g, "")); if (n > 0) setAmount(n.toFixed(2)); }}
            aria-invalid={!!errors.amount} aria-describedby={errors.amount ? "amt-err" : undefined}
          />
          {errors.amount && <span id="amt-err" className="error">{errors.amount}</span>}
        </div>
        <div className="field">
          <label className="t-label" htmlFor="addr">Pay to</label>
          <div className="input-with-btn">
            <input
              id="addr" ref={toRef} autoComplete="off" spellCheck={false} value={to} placeholder="0x…"
              onChange={(e) => setTo(e.target.value.trim())}
              aria-invalid={!!errors.to} aria-describedby={errors.to ? "addr-err" : undefined}
            />
            <button type="button" className="icon-btn" onClick={paste} aria-label="Paste address" title="Paste">
              <ClipboardText size={18} aria-hidden />
            </button>
          </div>
          {errors.to && <span id="addr-err" className="error">{errors.to}</span>}
        </div>
        <div><button className="btn btn-secondary" type="submit">Continue</button></div>
      </form>

      <div className="empty">
        <span className="t-title">Nothing has landed yet</span>
        <p className="t-body-sm">Share your pay link or send USDC to your Nest address. The first payment invests within a minute.</p>
        <button className="btn btn-secondary" onClick={() => copy(payLink(), "Pay link")}><Copy className="icon" size={18} weight="bold" aria-hidden />Copy my pay link</button>
      </div>
    </section>
  );
}

function Tokens() {
  const roles = ["bg", "surface", "raised", "border", "border-vis", "kept", "ink", "muted", "accent", "warning", "error"];
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => {
    const read = () => setVals(Object.fromEntries(roles.map((r) => [r, getComputedStyle(document.documentElement).getPropertyValue(`--${r}`).trim()])));
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-variant"] });
    return () => obs.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="panel" aria-labelledby="tokens-title">
      <div className="panel-head">
        <h2 className="t-title" id="tokens-title">Tokens and type</h2>
      </div>
      <div className="swatches">
        {roles.map((r) => (
          <button key={r} className="swatch" onClick={() => copy(vals[r], `--${r}`)} aria-label={`Copy ${r} colour ${vals[r] ?? ""}`}>
            <span className="swatch-chip" style={{ background: `var(--${r})` }} />
            <span className="t-meta" style={{ color: "var(--ink)" }}>{r}</span>
            <span className="t-meta">{vals[r]}</span>
          </button>
        ))}
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        <span className="t-stat-hero">1,250.00</span>
        <span className="t-heading">Your pay lands here and invests itself.</span>
        <span>Every payment is split by your rule, in your own wallet.</span>
        <span className="t-data">0.37258 NVDAc · $134.20 · +0.19%</span>
        <span className="t-label">Label · mono bold</span>
      </div>
    </section>
  );
}

export default function DesignGallery() {
  const [variant, setVariant] = useState<Variant>("olive");
  const [figures, setFigures] = useState<Figures>("martian");
  const [ground, setGround] = useState<GroundKind>("contour");
  useEffect(() => { document.documentElement.dataset.variant = variant; }, [variant]);
  useEffect(() => { document.documentElement.dataset.figures = figures; }, [figures]);
  // ?accent=base&figures=chivo&ground=weave opens a given combination, for links and screenshots.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const accent = q.get("accent"), fig = q.get("figures"), gr = q.get("ground");
    if (VARIANTS.some((v) => v.id === accent)) setVariant(accent as Variant);
    if (FIGURES.some((v) => v.id === fig)) setFigures(fig as Figures);
    if (GROUNDS.some((v) => v.id === gr)) setGround(gr as GroundKind);
  }, []);
  const pick = <T extends string>(label: string, items: { id: T; name: string }[], value: T, set: (v: T) => void) => (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span className="t-meta">{label}</span>
      <div className="track" role="group" aria-label={label}>
        {items.map((v) => (
          <button key={v.id} aria-pressed={value === v.id} onClick={() => set(v.id)}>{v.name}</button>
        ))}
      </div>
    </div>
  );
  return (
    <TipProvider>
      <Ground kind={ground} />
      <div className="gallery-bar">
        {pick("Accent", VARIANTS, variant, setVariant)}
        {pick("Figures", FIGURES, figures, setFigures)}
        {pick("Ground", GROUNDS, ground, setGround)}
        <span className="t-meta" style={{ marginInlineStart: "auto" }}>Figures are examples</span>
      </div>
      <TopBar nav={<GalleryNav />} right={<Address value={WALLET} />} />
      <main className="page app" id="content" tabIndex={-1}>
        <h1 className="sr-only">Home</h1>
        <Summary usdc={1000} inStocks={455.05} week={{ spent: 8, cap: 20 }} rule={{ keep: 80, picked: ["NVDA", "ANT"], limit: 20 }} onEditRule={() => {}} />
        <Notice tone="warning" title="Base network only. USDC sent on another network does not arrive." />
        <Notice title="Not available to US persons. Stock tokens are not the shares themselves.">Stock tokens are issued by Coinbase and give economic exposure to the shares.</Notice>
        <div className="cols">
          <GalleryRule />
          <div className="stack">
            <LastPayment />
            <section className="panel" aria-labelledby="g-add-title">
              <div className="panel-head">
                <h2 className="t-title" id="g-add-title">Add money</h2>
                <GalleryModes />
              </div>
              <PrivateLinks account={WALLET as `0x${string}`} live />
            </section>
            <GalleryActivity />
          </div>
        </div>
        <GalleryHoldings />
        <GalleryLinks />
        <Parts />
        <Tokens />
      </main>
      <Toaster />
    </TipProvider>
  );
}
