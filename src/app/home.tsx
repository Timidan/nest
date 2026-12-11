"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowSquareOut, ChartLineUp, CircleNotch, House, LinkSimple, Receipt, SignOut, SlidersHorizontal, Wallet } from "@phosphor-icons/react";
import { Activity, Balance, Holdings, PnlCard, RulePanel, Seats, SiteFooter, ruleTargets, Summary, TopBar, settleWait, short, type Holding, type Payment, type Prices, type RuleDraft, type Selling, type SellingAction, type Week } from "./account";
import { ModeMark, NestMark } from "./brand";
import { Ground } from "./ground";
import { Guarantees, HowItWorks, Indexes, LiveProof, PriceTape, Usage, type Pulse } from "./landing";
import { stringToHex } from "viem";
import { Address, copy, Notice, Said, Sheet, Skeleton, TipProvider, Toaster, toast, TokenIcon, walletError } from "./ui";
import { PrivateLinks, privateLinksOn } from "./private-links";
import { GiftCard, GiftEvent, GiftModal, GiftStrip, giftStatus, type GiftStatus } from "./gift";
import { SendSheet } from "./send";
import { AGENTS, BASESCAN, offMessage, ROUTER, ruleData, sellingMessage, USDC } from "@/lib/chain";
import { MIN_LEG, WEIGHT_DEFAULT } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";

// Two places, one component. "landing" (/): what Nest does, the rule you can already play with, and the proof, for
// everyone, connected or not. "app" (/app): your account once a wallet is connected; until then a little live data
// and a Connect wallet prompt.
type Signed = { signature: `0x${string}`; permission: Record<string, unknown> };
type View = {
  rule: RuleDraft | null; permission: { hash: string; approved: boolean; signed: Signed } | null;
  payments: Payment[]; holdings: Holding[]; usdc: number; week: Week | null; canJoin?: boolean; selling: Selling;
  telegram: { bot: string; linked: boolean } | null; // null until Nest's bot is running
};

const SAMPLE = process.env.NEXT_PUBLIC_SAMPLE_ACCOUNT?.toLowerCase(); // a real account, shown read-only before sign-in
// Base Account runs only in the browser, so it loads when first used rather than with the page.
type Provider = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
let sdkProvider: Provider | undefined;
const provider = async (): Promise<Provider> => {
  if (sdkProvider) return sdkProvider;
  const { createBaseAccountSDK } = await import("@base-org/account/browser");
  return (sdkProvider = createBaseAccountSDK({ appName: "Nest", appChainIds: [8453] }).getProvider() as Provider);
};
const spendPermissions = () => import("@base-org/account/spend-permission/browser");
// In-app browsers (X, Telegram, Instagram, Facebook…) cannot open Base Account's passkey window, so a wallet cannot
// connect there. Nest says so and opens the same page in the phone's own browser instead.
const inApp = () => {
  const ua = navigator.userAgent;
  if (/CoinbaseWallet|CoinbaseBrowser|BaseApp|\bBase\//i.test(ua) || "ethereum" in window) return false; // a wallet's own browser connects fine
  return /\bwv\b|Twitter|FBA[NV]|Instagram|Telegram|Line\/|LinkedInApp|TikTok|musical_ly/i.test(ua);
};
const openOutside = async () => {
  const ua = navigator.userAgent, page = `${location.host}${location.pathname === "/" ? "/app" : location.pathname}${location.search}`;
  await copy(`https://${page}`, "Link"); // if the phone refuses the hand-off, the link is ready to paste
  // Android: name Chrome itself; in-app browsers often find no handler for a bare https intent.
  location.href = /Android/i.test(ua) ? `intent://${page}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.android.chrome;end`
    : /iPhone|iPad|iPod/i.test(ua) ? `x-safari-https://${page}` : `https://${page}`;
};
class Elsewhere extends Said {} // sign-in sent to the real browser: the sheet says it, no toast
// Several calls signed at once by the user's own wallet (EIP-5792), all or none; resolves once Base confirms them.
// With `sponsored`, Nest's paymaster pays the network fee (/api/paymaster).
async function sendCalls(from: string, calls: { to: string; data: string }[], sponsored: boolean) {
  const p = await provider();
  const capabilities = sponsored ? { paymasterService: { url: `${location.origin}/api/paymaster` } } : undefined;
  const sent = (await p.request({ method: "wallet_sendCalls", params: [{ version: "2.0.0", chainId: "0x2105", from, atomicRequired: true, calls: calls.map((c) => ({ ...c, value: "0x0" })), capabilities }] })) as string | { id: string };
  const id = typeof sent === "string" ? sent : sent.id;
  for (let i = 0; i < 90; i++) {
    const s = (await p.request({ method: "wallet_getCallsStatus", params: [id] })) as { status: number };
    if (s.status === 200) return;
    if (s.status >= 500) throw new Said("Base undid the sale, so your shares stayed in your wallet. The price likely moved; try again.");
    if (s.status >= 400) throw new Said("Your wallet did not send the sale, so nothing changed. Try again in a minute.");
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Said("The sale is still waiting on Base. Reload in a minute to see it.");
}
const phoneBrowser = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "Safari" : /Android/i.test(navigator.userAgent) ? "Chrome" : null;
const fetchView = async (a: string): Promise<View> => (await fetch(`/api/account?address=${a}`)).json();

// Phones: the signed-in app is three tabs behind a bar at the bottom; wider screens show every section at once.
const TABS = [["home", "Home", House], ["activity", "Activity", Receipt], ["stocks", "Stocks", ChartLineUp]] as const;
type Tab = (typeof TABS)[number][0];

export function Home({ area }: { area: "landing" | "app" }) {
  const [account, setAccount] = useState<string | null>(null);
  const [ready, setReady] = useState(false); // false until we know whether this browser is signed in
  const [view, setView] = useState<View | null>(null);
  const [sample, setSample] = useState<View | null>(null);
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [outside, setOutside] = useState(false); // the "open in your browser" sheet
  const [embedded, setEmbedded] = useState(false); // this page is inside another app's browser
  const [phone, setPhone] = useState<string | null>(null); // the phone's own browser, by name
  useEffect(() => { setEmbedded(inApp()); setPhone(phoneBrowser()); }, []);
  const [loadFailed, setLoadFailed] = useState(false);
  const seen = useRef<Map<string, string> | null>(null); // each payment's state at the last poll, to say what changed
  const [ruleOpen, setRuleOpen] = useState(false); // signed in, the rule is edited in a sheet opened from the top band
  // A shared mix or an index's Follow link (?basket=…) opens the rule sheet, which fills itself from the link.
  useEffect(() => { if (account && new URLSearchParams(location.search).get("basket")) setRuleOpen(true); }, [account]);
  const [sendOpen, setSendOpen] = useState(false); // signed in, the rule is edited in a sheet opened from the top band
  const [mode, setMode] = useState<"public" | "private">("public"); // how clients pay in; remembered per account
  useEffect(() => { if (account) setMode(localStorage.getItem(`nest.pay-mode.${account}`) === "private" ? "private" : "public"); }, [account]);
  const pickMode = (m: "public" | "private") => { setMode(m); localStorage.setItem(`nest.pay-mode.${account}`, m); };

  const [tab, setTab] = useState<Tab>("home");
  const [tabDir, setTabDir] = useState(1); // the new tab slides in from its side
  const goTab = (t: Tab) => {
    if (t === tab) return;
    setTabDir(TABS.findIndex((x) => x[0] === t) > TABS.findIndex((x) => x[0] === tab) ? 1 : -1);
    setTab(t);
    scrollTo({ top: 0 });
  };
  // Landing, phones: once the rule card has scrolled away, "Open app" rides at the bottom of the screen.
  const heroCard = useRef<HTMLDivElement>(null);
  const [pastHero, setPastHero] = useState(false);
  useEffect(() => {
    const el = heroCard.current;
    if (area !== "landing" || !el) return;
    const check = () => setPastHero(el.getBoundingClientRect().bottom < 56);
    check();
    addEventListener("scroll", check, { passive: true });
    addEventListener("resize", check);
    return () => { removeEventListener("scroll", check); removeEventListener("resize", check); };
  }, [area]);
  useEffect(() => { document.documentElement.toggleAttribute("data-past-hero", pastHero); }, [pastHero]);

  // Gift boxes: every wallet that has not opened one sees it, claims it in a modal (rule, Telegram, then the box).
  const [gift, setGift] = useState<GiftStatus | null>(null);
  const [giftOpen, setGiftOpen] = useState(false);
  useEffect(() => { if (area === "app" && ready) giftStatus(account ?? undefined).then(setGift).catch(() => {}); }, [area, ready, account]);
  const giftWaiting = !!gift?.open && !gift.claimed;

  useEffect(() => {
    // The landing page is the same for everyone; only the app reads the connected wallet.
    if (area === "app") setAccount(localStorage.getItem("nest.account"));
    setReady(true);
  }, [area]);
  const load = useCallback(async (a: string) => {
    try {
      const res = await fetch(`/api/account?address=${a}`);
      if (!res.ok) throw new Error();
      const v = (await res.json()) as View;
      setView(v);
      setLoadFailed(false);
      if (seen.current) for (const p of v.payments) {
        const before = seen.current.get(p.id);
        if (!before) toast(p.state === "investing" ? `Payment landed. Investing ${p.line}.` : p.state === "invested" ? `Payment landed. Invested ${p.line}.` : p.state === "landed" ? `Payment landed: ${p.line}.` : `Payment landed. ${p.line}`);
        else if (before !== "invested" && p.state === "invested") toast(`Invested ${p.line}.`);
        else if (before === "investing" && (p.state === "kept" || p.state === "failed")) toast(p.line);
      }
      seen.current = new Map(v.payments.map((p) => [p.id, p.state]));
    } catch {
      setLoadFailed(true); // the last good view stays on screen; the next poll or Retry clears this
    }
  }, []);
  useEffect(() => {
    const pull = () => fetch("/api/pulse").then((r) => r.json()).then(setPulse).catch(() => {});
    pull();
    const t = setInterval(pull, 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!account) { if (SAMPLE) fetchView(SAMPLE).then(setSample); return; }
    load(account);
    const t = setInterval(() => load(account), 15_000); // a landing payment shows up without a reload
    return () => clearInterval(t);
  }, [account, load]);

  const prices: Prices = useMemo(() => Object.fromEntries((pulse?.prices ?? []).filter((p) => p.price).map((p) => [p.ticker, p.price!])), [pulse]);

  const signIn = async () => {
    if (inApp()) { setOutside(true); throw new Elsewhere("Open Nest in your browser to connect your wallet."); }
    const [a] = await ((await provider()).request({ method: "eth_requestAccounts" }) as Promise<string[]>).catch((e) => {
      // On a phone, any failure that is not the user cancelling may be a browser that blocks the passkey window
      // (some in-app browsers are not recognisable from their name): offer the phone's own browser.
      const text = e instanceof Error ? e.message : String(e), cancelled = (e as { code?: number })?.code === 4001 || /reject|denied|cancel|closed/i.test(text);
      if (phoneBrowser() && !cancelled) setOutside(true);
      throw e;
    });
    localStorage.setItem("nest.account", a.toLowerCase());
    setAccount(a.toLowerCase());
  };
  const headerSignIn = async () => {
    setSigningIn(true);
    try { await signIn(); } catch (e) { if (!(e instanceof Elsewhere)) toast(walletError(e)); } finally { setSigningIn(false); }
  };
  // On the landing page, connecting opens the app (with any ?basket= mix carried along).
  const enter = async () => { await signIn(); location.assign(`/app${location.search}`); };
  const signOut = () => { localStorage.removeItem("nest.account"); setAccount(null); setView(null); setLoadFailed(false); seen.current = null; };

  // One signature: a weekly USDC allowance for the router, with the whole rule signed in: the picked stocks (the router
  // refuses any other), the split and the weights. The server reads the rule back out of what was signed.
  const allow = async (rule: RuleDraft) => {
    const tokens = rule.picked.map((t) => STOCKS.find((s) => s.ticker === t)!.token);
    const { requestSpendPermission } = await spendPermissions();
    const permission = await requestSpendPermission({
      account: account!, spender: ROUTER!, token: USDC, chainId: 8453, allowance: BigInt(rule.limit) * 1_000_000n, periodInDays: 7,
      extraData: ruleData(tokens, rule.keep * 100, rule.picked.map((t) => rule.weights?.[t] ?? WEIGHT_DEFAULT), !!rule.settled), provider: (await provider()) as never,
    });
    const res = await fetch("/api/permission", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ permission, notUs: true }) });
    if (!res.ok) throw new Said((await res.json()).error);
    await load(account!);
  };

  // Turning off costs the user nothing: they sign a short message (no transaction), Nest stops at once,
  // and the operator cancels the permission on chain through the router.
  const turnOff = async () => {
    const p = view!.permission!;
    const signedAt = new Date().toISOString();
    const signature = await (await provider()).request({ method: "personal_sign", params: [stringToHex(offMessage(account!, p.hash, signedAt)), account] });
    const res = await fetch("/api/permission", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, hash: p.hash, signedAt, signature }) });
    const body = await res.json();
    if (!res.ok) throw new Said(body.error);
    await load(account!);
    if (body.inFlight) return "Rule turned off. One buy was already on its way and may still complete.";
    // An approved agent is stopped by the revocation on Base, which the server sends now; until it lands, it is not.
    if (AGENTS) return "Rule turned off. Nest stops now; any agent you approved stops once Base confirms the turn-off.";
  };

  // Selling to rebalance. Allow: one wallet prompt per stock of the rule the wallet holds, each a weekly limit of a
  // quarter of what it holds now, for 90 days, carrying the rule's mix (the rebalancer reads it). Stop and rebalance
  // now are free signed messages, like turning the rule off.
  const selling = async (what: SellingAction) => {
    const r = view!.rule!;
    if (what === "allow") {
      // Nest first reserves the exact limits (so it can always cancel them), then the wallet signs each one as given.
      const res = await fetch("/api/sell-limits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, reserve: true }) });
      const { grants, error } = (await res.json()) as { grants?: { ticker: string; permission: { spender: string; token: string; allowance: string; start: number; end: number; salt: string; extraData: string } }[]; error?: string };
      if (!res.ok || !grants) throw new Said(error ?? "Unable to allow selling. Reload and retry.");
      const { requestSpendPermission } = await spendPermissions();
      for (const g of grants) {
        const p = g.permission;
        const permission = await requestSpendPermission({
          account: account!, spender: p.spender, token: p.token, chainId: 8453, allowance: BigInt(p.allowance), periodInDays: 7,
          start: new Date(p.start * 1000), end: new Date(p.end * 1000), salt: p.salt, extraData: p.extraData, provider: (await provider()) as never,
        });
        const done = await fetch("/api/sell-limits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ permission }) });
        if (!done.ok) { await load(account!); throw new Said((await done.json()).error); }
      }
      await load(account!);
      return `Nest may now sell ${grants.map((g) => g.ticker).join(", ")} to rebalance.`;
    }
    const kind = what === "stop" ? "Stop selling" : "Rebalance now";
    const signedAt = new Date().toISOString();
    const signature = await (await provider()).request({ method: "personal_sign", params: [stringToHex(sellingMessage(kind, account!, signedAt)), account] });
    const res = await fetch("/api/sell-limits", { method: what === "stop" ? "DELETE" : "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, signedAt, signature }) });
    if (!res.ok) throw new Said((await res.json()).error);
    await load(account!);
    return what === "stop" ? "Selling stopped. Nest cancels your limits on Base." : "Asked. Nest checks your mix within a few minutes.";
  };

  // Telegram: both directions are a free signed message. Connect returns the one-time link to Nest's bot.
  const telegram = async (what: "connect" | "disconnect") => {
    const kind = what === "connect" ? "Connect Telegram" : "Disconnect Telegram";
    const signedAt = new Date().toISOString();
    const signature = await (await provider()).request({ method: "personal_sign", params: [stringToHex(sellingMessage(kind, account!, signedAt)), account] });
    const res = await fetch("/api/telegram", { method: what === "connect" ? "POST" : "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, signedAt, signature }) });
    const body = (await res.json()) as { url?: string; error?: string };
    if (!res.ok) throw new Said(body.error ?? "Unable to reach Telegram. Try again.");
    await load(account!);
    return body.url ?? "";
  };

  const on = !!(view?.rule && view.permission);
  const refresh = useCallback(async () => { if (account) await load(account); }, [account, load]);
  // The smallest payment the rule can invest: its invest share has to reach the minimum buy (MIN_LEG).
  const least = on ? (Math.ceil((MIN_LEG * 100) / (100 - view!.rule!.keep) / 1e4) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) : "";
  const rule = (
    <RulePanel
      saved={on ? view!.rule : null}
      signedIn={!!account}
      wallet={account ?? undefined}
      prices={prices}
      settleSeconds={pulse?.settleSeconds}
      spent={view?.week?.spent}
      held={view ? Object.fromEntries(view.holdings.map((h) => [h.ticker, h.now ?? 0])) : undefined}
      unavailable={pulse?.us ? "Nest is not available in the US." : !ROUTER ? "Investing starts when Nest's contract is deployed." : view?.canJoin === false ? "Nest is in a closed pilot. Sign-ups open soon." : undefined}
      onSignIn={area === "landing" ? enter : signIn}
      onAllow={allow}
      onTurnOff={turnOff}
      bare={!!account}
      onDone={() => setRuleOpen(false)}
    />
  );

  return (
    <TipProvider>
      <Ground kind="contour" />
      <TopBar
        nav={area === "landing" && (
          <nav aria-label="Main" className="nav-text">
            <a href="#usage">Usage</a><a href="#how">How it works</a><a href="#indexes">Indexes</a><a href="#safety">Safety</a>
          </nav>
        )}
        right={area === "landing" ? (
          <a className="btn btn-primary btn-s" href="/app">Open app</a>
        ) : account ? (
          <>
            <Address value={account} />
            <button className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out"><SignOut size={18} aria-hidden /></button>
          </>
        ) : ready && (
          <button className="btn btn-primary btn-s" onClick={headerSignIn} disabled={signingIn}>
            {signingIn ? <CircleNotch className="icon spin" size={16} weight="bold" aria-hidden /> : <Wallet className="icon" size={16} weight="bold" aria-hidden />}
            Connect wallet
          </button>
        )}
      />

      {area === "landing" ? (
        <main className="landing" id="content" tabIndex={-1} data-ready={ready || undefined}>
          <div className="ge-wrap"><GiftStrip /></div>
          <section className="hero">
            <div className="hero-copy">
              <h1 className="t-display">Your pay lands here and invests itself.</h1>
            </div>
            <div className="hero-card" ref={heroCard}>{rule}</div>
            <LiveProof pulse={pulse} privatePay={pulse?.privatePay} />
          </section>

          <PriceTape prices={pulse?.prices ?? []} />
          <Usage pulse={pulse} />
          <HowItWorks privatePay={pulse?.privatePay} />
          <GiftEvent />
          <Indexes />
          <Guarantees router={pulse?.router ?? null} />

          <section className="section closing" aria-label="Open the app">
            <div className="closing-cta">
              <div><h2 className="t-heading">Your next payment can invest itself.</h2><p className="t-body-sm">Sign in with a Base passkey. Nothing to install.</p></div>
              <a className="btn btn-primary" href="/app">Open app</a>
            </div>
            {!pulse?.router && <Notice title="Not live on Base yet." />}
            {sample && (
              <div className="cols">
                <Holdings rows={sample.holdings} market={pulse?.prices} compact title="A real Nest account" titleLink={
                  <a className="link" href={`${BASESCAN}/address/${SAMPLE}`} target="_blank" rel="noopener noreferrer">
                    {short(SAMPLE!)} <ArrowSquareOut className="icon" size={14} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
                  </a>} />
                <Activity rows={sample.payments} />
              </div>
            )}
          </section>
          <div className="phone-cta" data-on={pastHero || undefined} aria-hidden={!pastHero}>
            <a className="btn btn-primary" href="/app" tabIndex={pastHero ? undefined : -1}>Open app</a>
          </div>
        </main>
      ) : !account ? (
        <main className="page app" id="content" tabIndex={-1} data-ready={ready || undefined}>
          <h1 className="sr-only">Nest</h1>
          <section className="panel connect-panel" aria-labelledby="connect-title">
            <NestMark size={44} />
            <h2 className="t-heading" id="connect-title">Your pay, invested on Base</h2>
            <p className="t-body-sm">USDC lands in your wallet and your rule buys Coinbase stock tokens with part of it.</p>
            {gift?.open && <Notice title={`A gift box of USDC is waiting: make your Nest wallet to open it. ${gift.left} left.`} />}
            {embedded && <Notice tone="warning" title="This app's browser can't connect a wallet." action={<button className="link-btn" onClick={openOutside}>Open in {phone ?? "your browser"}</button>} />}
            <button className="btn btn-primary" onClick={headerSignIn} disabled={!ready || signingIn} data-loading={signingIn}>
              {signingIn ? <CircleNotch className="icon spin" size={18} weight="bold" aria-hidden /> : <TokenIcon ticker="BASE" size={18} />}Continue with Base Account
            </button>
            <p className="t-meta">Coinbase&apos;s passkey wallet. Nothing to install.</p>
            {phone && !embedded && <button className="link-btn" onClick={openOutside}>Trouble connecting? Open in {phone}</button>}
          </section>
        </main>
      ) : (
        <main className="page app" id="content" tabIndex={-1} data-tab={tab} style={{ "--dir": tabDir } as React.CSSProperties}>
          <h1 className="sr-only">Your Nest</h1>
          {loadFailed && (
            <Notice tone="warning" title={view ? "Unable to refresh. Showing what loaded last." : "Unable to load your account. Check your connection."}
              action={<button className="link-btn" onClick={() => load(account)}>Retry</button>} />
          )}
          <div className="tabpane" data-tab="home">
            {giftWaiting && <GiftCard left={gift!.left} ruleOn={on} onOpen={() => setGiftOpen(true)} />}
            <Balance usdc={view?.usdc ?? 0} inStocks={(view?.holdings ?? []).reduce((s, h) => s + (h.now ?? 0), 0)} week={view?.week ?? null} loading={!view}
              rule={on ? view!.rule : null} onEditRule={() => setRuleOpen(true)} onSend={() => setSendOpen(true)}
              onReceive={() => document.getElementById("add")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })} />
            <Summary usdc={view?.usdc ?? 0} inStocks={(view?.holdings ?? []).reduce((s, h) => s + (h.now ?? 0), 0)} week={view?.week ?? null} loading={!view}
              rule={on ? view!.rule : null} onEditRule={() => setRuleOpen(true)} onSend={() => setSendOpen(true)} />
            {view && <PnlCard rows={view.holdings} />}
          </div>
          {view && <SendSheet open={sendOpen} onClose={() => setSendOpen(false)} account={account as `0x${string}`} usdc={view.usdc} stocks={view.holdings}
            sendTx={async (tx) => (await provider()).request({ method: "eth_sendTransaction", params: [tx] })} onSent={() => load(account!)} />}
          <Sheet open={ruleOpen} onOpenChange={setRuleOpen} title="Your rule">{rule}</Sheet>
          <div className="cols app-cols">
            <div className="tabpane" data-tab="home">
              <section className="panel" id="add" aria-labelledby="add-title">
                <div className="panel-head">
                  <h2 className="t-title" id="add-title">Add money</h2>
                  {on && privateLinksOn && (
                    <div className="track" role="group" aria-label="How clients pay you">
                      <button aria-pressed={mode === "public"} onClick={() => pickMode("public")}><ModeMark mode="public" />Public</button>
                      <button aria-pressed={mode === "private"} onClick={() => pickMode("private")}><ModeMark mode="private" />Private</button>
                    </div>
                  )}
                </div>
                {on && privateLinksOn && mode === "private" ? <>
                  <PrivateLinks account={account as `0x${string}`} live={!!pulse?.privatePay} />
                </> : <>
                <p className="t-body-sm">
                  {on ? `Invested ${view!.rule!.settled ? settleWait(pulse?.settleSeconds) : "about a minute"} after it lands.`
                    : "Money that lands before your rule is on stays as USDC."}
                </p>
                <div className="row">
                  <Address value={account} />
                  {!on && view && <button className="btn btn-secondary btn-s" onClick={() => setRuleOpen(true)}>Set your rule</button>}
                  {on && (
                    <button className="btn btn-secondary btn-s" onClick={() => copy(`${location.origin}/pay/${account}`, "Pay link")}>
                      <LinkSimple className="icon" size={16} weight="bold" aria-hidden />Copy pay link
                    </button>
                  )}
                </div>
                <Notice tone="warning" title="Base network only. USDC sent on another network does not arrive." />
                {on && <Notice title="Sending from Binance, Bybit or another exchange">
                  <ol className="howto">
                    <li>Open Withdraw and choose USDC.</li>
                    <li>Paste your Nest address (copy it above).</li>
                    <li>Choose the <strong>Base</strong> network. Not Ethereum, BNB Chain or Tron.</li>
                    <li>Send at least {least} first.</li>
                  </ol>
                </Notice>}
                </>}
              </section>
            </div>
            <div className="tabpane" data-tab="activity">
              <Activity rows={view?.payments ?? []} loading={!view} empty={
                <div className="empty">
                  <p className="t-title">No payments yet</p>
                  <p className="t-body-sm">{on ? "Share your pay link. Each payment shows here as it lands and is invested." : "Set your rule, then share your pay link."}</p>
                  {on ? <button className="btn btn-secondary btn-s" onClick={() => copy(`${location.origin}/pay/${account}`, "Pay link")}><LinkSimple className="icon" size={16} weight="bold" aria-hidden />Copy my pay link</button>
                    : <button className="btn btn-secondary btn-s" onClick={() => setRuleOpen(true)}><SlidersHorizontal className="icon" size={16} weight="bold" aria-hidden />Set your rule</button>}
                </div>} onRetry={async (id) => {
                const res = await fetch("/api/retry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, id }) });
                toast(res.ok ? "Trying the buy again. It shows here in a minute." : ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Unable to try again. Reload and retry.");
                await load(account!);
              }} />
            </div>
          </div>
          <div className="tabpane" data-tab="stocks">
          {view && view.holdings.length > 0
              ? <Holdings rows={view.holdings} market={pulse?.prices} targets={on ? ruleTargets(view.rule!) : undefined} selling={on ? view.selling : undefined} onSelling={selling}
                  sell={account ? { account, send: (calls, sponsored) => sendCalls(account, calls, sponsored), onSold: () => load(account) } : undefined} />
              : <section className="panel"><div className="panel-head"><h2 className="t-title">Your stocks</h2></div>
                {view ? (
                  <div className="empty">
                    <p className="t-title">No stocks yet</p>
                    <p className="t-body-sm">{on ? "Your rule buys them a minute after USDC lands." : "Set your rule and the next payment buys them."}</p>
                    {!on && <button className="btn btn-secondary btn-s" onClick={() => setRuleOpen(true)}><SlidersHorizontal className="icon" size={16} weight="bold" aria-hidden />Set your rule</button>}
                  </div>
                ) : <div className="stack-s">{[0, 1, 2].map((i) => <Skeleton key={i} h={44} />)}</div>}
              </section>}
          </div>
          {on && (view!.permission!.approved || view!.telegram) && (
            <div className="tabpane" data-tab="home">
              <Seats account={account as `0x${string}`} skillUrl={process.env.NEXT_PUBLIC_BANKR_SKILL_URL} bankr={!!view!.permission!.approved} /* the skill reads the rule from Base: approved there at Nest's first buy */
                sendTx={async (tx) => (await provider()).request({ method: "eth_sendTransaction", params: [tx] })}
                telegram={view!.telegram ? { linked: view!.telegram.linked, onConnect: () => telegram("connect"), onDisconnect: async () => { await telegram("disconnect"); } } : undefined} />
            </div>
          )}
          <GiftModal open={giftOpen} onClose={() => setGiftOpen(false)} account={account} invest={view?.rule ? 100 - view.rule.keep : 0} picks={view?.rule?.picked ?? []} ruleOn={on} telegram={view?.telegram ? { linked: view.telegram.linked } : null}
            privateOn={on && privateLinksOn && !!pulse?.privatePay} onSetRule={() => setRuleOpen(true)} onConnectTelegram={() => telegram("connect")}
            onRefresh={refresh} onClaimed={() => { setGift((g) => (g ? { ...g, claimed: true } : g)); load(account); }} />
          <nav className="tabbar" aria-label="Sections" style={{ "--t": TABS.findIndex((x) => x[0] === tab) } as React.CSSProperties}>
            <div className="tabbar-track">
              {TABS.map(([id, label, Icon]) => (
                <button key={id} aria-pressed={tab === id} onClick={() => goTab(id)}>
                  <Icon size={22} weight={tab === id ? "fill" : "regular"} aria-hidden />{label}
                </button>
              ))}
            </div>
          </nav>
        </main>
      )}
      <Sheet open={outside} onOpenChange={setOutside} title={`Open Nest in ${phone ?? "your browser"}`}>
        <p className="t-body-sm">{embedded ? "This app's built-in browser can't open the passkey window your Base Account signs with." : "Your wallet didn't open. This browser may be blocking the passkey window your Base Account signs with."} Open Nest in {phone ?? "Safari or Chrome"} and connect there.</p>
        <button className="btn btn-primary" onClick={openOutside}><ArrowSquareOut className="icon" size={18} weight="bold" aria-hidden />Open in {phone ?? "your browser"}</button>
        <button className="btn btn-secondary" onClick={() => copy(`${location.origin}${location.pathname === "/" ? "/app" : location.pathname}${location.search}`, "Link")}><LinkSimple className="icon" size={18} weight="bold" aria-hidden />Copy link</button>
        <p className="t-meta">If {phone ?? "your browser"} does not open, paste the copied link into it.</p>
      </Sheet>
      {ready && <SiteFooter />}
      <Toaster />
    </TipProvider>
  );
}
