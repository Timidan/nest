"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowSquareOut, LinkSimple, SignOut, SlidersHorizontal } from "@phosphor-icons/react";
import { basketFrom, mixGap, MixSheet, PnlCard, Seats, short, SiteFooter, TelegramSeat, ruleTargets, settleWait, type Holding, type Payment, type Prices, type RuleDraft, type Selling, type SellingAction, type Week } from "./account";
import { LiveApp, LiveShell, liveTheme, Theme } from "./design/directions/d4";
import { OnePayment } from "./design/directions/one-payment";
import { LiveNotice, LiveSheet, LiveSkeleton, pill, ui, useHtmlTheme } from "./design/directions/parts";
import { AddMoneySheet, PayLinkSheet, SendSheet } from "./design/directions/money-sheets";
import { RuleSheet, type SavedRule } from "./design/directions/rule-sheet";
import { Rehearsal } from "./rehearsal";
import { StockSheet } from "./stock";
import { Setup } from "./design/directions/setup";
import { ruleOf, toModel } from "./live-model";
import { InstallButton } from "./pwa";
import { isAddress, stringToHex, type Hex } from "viem";
import { copy, Said, TipProvider, Toaster, toast, walletError, toApp } from "./ui";
import { PrivateLinks, privateLinksOn } from "./private-links";
import { ethOf, NO_ETH, sendAsset } from "./send";
import { AGENTS, offMessage, ROUTER, ruleData, sellingMessage, USDC } from "@/lib/chain";
import { LIMITS, MIN_LEG, WEIGHT_DEFAULT } from "@/lib/rules";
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
/** What /api/pulse answers: live prices and Nest's state on Base, read for the app's figures. */
export type Pulse = {
  prices: { ticker: string; name: string; price: number | null; ref: number | null; refAt: number | null }[];
  proof: { accounts: number; payments: number; buys: number; invested: number; gifts?: number };
  recent?: { at: number; account: string; team: boolean; paid: number; tx: string; bought: { ticker: string; tokens: number }[] }[];
  router: string | null;
  us?: boolean; // the host says this visitor is in the US, where Nest is not offered
  settleSeconds?: number | null; // how far behind Base's safe block is running, measured now
  head?: { block: number; at: number } | null; // Base's newest block when the server last read it (ms)
  privatePay?: boolean; // the private pool is deployed and its payout worker is running
};

/** A mix to start the rule sheet from: a shared or followed one in the address, else (for a first rule) what was tried on the landing page. */
const carriedMix = (on: boolean): Partial<SavedRule> | null => {
  const linked = basketFrom(location.search);
  if (linked) return { weights: linked.weights };
  if (on) return null;
  try {
    const tried = JSON.parse(sessionStorage.getItem("nest.try") ?? "null"), mix = tried && basketFrom(`?basket=${tried.basket}`);
    const limit = LIMITS.includes(Number(tried?.limit)) ? Number(tried.limit) : undefined; // the weekly limit picked with it
    return mix ? { keep: Math.min(95, Math.max(20, Math.round(Number(tried.keep) / 5) * 5 || 80)), weights: mix.weights, ...(limit && { limit }) } : null;
  } catch { return null; }
};
class Elsewhere extends Said {} // sign-in sent to the real browser: the sheet says it, no toast
const phoneBrowser = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "Safari" : /Android/i.test(navigator.userAgent) ? "Chrome" : null;


export function Home({ area }: { area: "landing" | "app" }) {
  const [account, setAccount] = useState<string | null>(null);
  const current = useRef<string | null>(null); // the account whose view is on screen: a late answer for another one is dropped
  const [ready, setReady] = useState(false); // false until we know whether this browser is signed in
  const [view, setView] = useState<View | null>(null);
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
  const [eth, setEth] = useState<bigint | null>(null); // the wallet's ETH, read when Send opens: a stock send pays its own gas
  useEffect(() => { if (sendOpen && account) ethOf(account as Hex).then(setEth, () => setEth(null)); }, [sendOpen, account]);
  const [mode, setMode] = useState<"public" | "private">("public"); // how clients pay in; remembered per account
  useEffect(() => { if (account) setMode(localStorage.getItem(`nest.pay-mode.${account}`) === "private" ? "private" : "public"); }, [account]);
  const pickMode = (m: "public" | "private") => { setMode(m); localStorage.setItem(`nest.pay-mode.${account}`, m); };

  // The account's own sheets, opened from the balance card and the setup steps.
  const [addOpen, setAddOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false); // Connected apps, from the corner of Your stocks
  const [stockOpen, setStockOpen] = useState<string | null>(null); // the stock whose sheet is open
  const [mixOpen, setMixOpen] = useState(false);
  const [play, setPlay] = useState(0); // goes up when a payment has just arrived: the home plays it once
  // A new account walks the setup steps until they are finished or skipped, which is remembered per wallet.
  const [setupFor, setSetupFor] = useState<{ account: string; is: "run" | "done" } | null>(null);
  const setup = account && setupFor?.account === account ? setupFor.is : "unknown";
  const endSetup = () => { if (account) { localStorage.setItem(`nest.setup.${account}`, "done"); setSetupFor({ account, is: "done" }); } };
  useEffect(() => { // decided once, when the account first loads: only a wallet with no rule, no money and nothing landed is new
    if (!account || setup !== "unknown") return;
    if (localStorage.getItem(`nest.setup.${account}`) === "done") return setSetupFor({ account, is: "done" });
    if (!view || current.current !== account) return; // a view still the last wallet's never decides this one's setup
    if ((view.rule && view.permission) || view.usdc > 0 || view.payments.length > 0) endSetup();
    else setSetupFor({ account, is: "run" });
  }, [account, view, setup]); // eslint-disable-line react-hooks/exhaustive-deps
  const { dark, flip } = useHtmlTheme(); // light or dark lives on <html data-theme> (layout.tsx)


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
      if (a !== current.current) return;
      setView(v);
      setLoadFailed(false);
      if (seen.current) for (const p of v.payments) {
        if (p.id.startsWith("sale:")) continue; // the sell box says how its sale went
        const before = seen.current.get(p.id);
        // A payment that has been invested is played on the home, which also says it: no toast on top of that.
        const payment = !/^(agent|rebalance):/.test(p.id), invested = p.state === "invested" && before !== "invested";
        if (payment && invested) setPlay((n) => n + 1);
        else if (!before) toast(!payment ? `${p.line}.` : p.state === "investing" ? `Payment landed. Investing ${p.line}.` : p.state === "landed" ? `Payment landed: ${p.line}.` : `Payment landed. ${p.line}`);
        else if (invested) toast(`Invested ${p.line}.`);
        else if (before === "investing" && (p.state === "kept" || p.state === "failed")) toast(p.line);
      }
      seen.current = new Map(v.payments.map((p) => [p.id, p.state]));
    } catch {
      if (a === current.current) setLoadFailed(true); // the last good view stays on screen; the next poll or Retry clears this
    }
  }, []);
  useEffect(() => {
    const pull = () => fetch("/api/pulse").then((r) => r.json()).then(setPulse).catch(() => {});
    pull();
    const t = setInterval(pull, 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    // Another wallet (or none): nothing of the last one's stays on screen or decides this one's setup.
    if (current.current !== account) { current.current = account; setView(null); setLoadFailed(false); seen.current = null; }
    if (!account) return;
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
      const allowed: string[] = [];
      try {
        for (const g of grants) {
          const p = g.permission;
          const permission = await requestSpendPermission({
            account: account!, spender: p.spender, token: p.token, chainId: 8453, allowance: BigInt(p.allowance), periodInDays: 7,
            start: new Date(p.start * 1000), end: new Date(p.end * 1000), salt: p.salt, extraData: p.extraData, provider: (await provider()) as never,
          });
          const done = await fetch("/api/sell-limits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ permission }) });
          if (!done.ok) { await load(account!); throw new Said((await done.json()).error); }
          allowed.push(g.ticker);
        }
      } catch (e) {
        if (!allowed.length) throw e;
        // The first stocks are already allowed on Nest: say so, rather than "nothing changed".
        await load(account!);
        throw new Said(`Nest may now sell ${allowed.join(", ")}, not ${grants.map((g) => g.ticker).filter((t) => !allowed.includes(t)).join(", ")}.`);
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

  // A permission that has run out buys nothing (the operator skips it): the rule shows as off and can be signed again as it is.
  const expired = !!view?.permission && Number(view.permission.signed.permission.end) * 1000 <= Date.now();
  const on = !!(view?.rule && view.permission) && !expired;
  // The smallest payment the rule can invest: its invest share has to reach the minimum buy (MIN_LEG).
  const least = on ? (Math.ceil((MIN_LEG * 100) / (100 - view!.rule!.keep) / 1e4) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) : "";

  const outsideSheet = (
      <LiveSheet open={outside} onClose={() => setOutside(false)} title={`Open Nest in ${phone ?? "your browser"}`} foot={<>
        <button className={pill.main} onClick={openOutside}><ArrowSquareOut size={18} weight="bold" aria-hidden />Open in {phone ?? "your browser"}</button>
        <button className={pill.quiet} onClick={() => copy(`${location.origin}${location.pathname === "/" ? "/app" : location.pathname}${location.search}`, "Link")}><LinkSimple size={18} weight="bold" aria-hidden />Copy link</button>
      </>}>
        <p className={ui.line}>{embedded ? "This app's built-in browser can't open the passkey window your Base Account signs with." : "Your wallet didn't open. This browser may be blocking the passkey window your Base Account signs with."} Open Nest in {phone ?? "Safari or Chrome"} and connect there.</p>
        <p className={ui.line}>If {phone ?? "your browser"} does not open, paste the copied link into it.</p>
      </LiveSheet>
  );

  // ── /app: the approved screens (setup, home, tabs, sheets) on the real account ───────────────────────────────────
  if (area === "app") {
    const payLink = account ? `${location.origin}/pay/${account}` : "";
    // What the wallet holds against the rule's mix: the stocks card says how far off it is and opens the sheet that rebalances.
    const values = Object.fromEntries((view?.holdings ?? []).map((s) => [s.ticker, s.now ?? 0])), held = Object.values(values).reduce((a, b) => a + b, 0);
    const targets = on ? ruleTargets(view!.rule!) : undefined, gap = targets ? mixGap(values, targets) : 0;
    const unavailable = pulse?.us ? "Nest is not available in the US." : !ROUTER ? "Investing starts when Nest's contract is deployed." : view?.canJoin === false ? "Nest is in a closed pilot. Sign-ups open soon." : undefined;
    const funded = !!view && (view.usdc > 0 || view.payments.length > 0);
    const retry = async (id: string) => {
      const res = await fetch("/api/retry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, id }) });
                toast(res.ok ? "Trying the buy again. It shows here in a minute." : ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Unable to try again. Reload and retry.");
                await load(account!);
    };
    const noPayments = on ? (
      <>
        <p className={ui.line}>Share your pay link. Each payment shows here as it lands and is invested.</p>
        {/* Paid privately, the public link would show the wallet: open the sheet that makes a private one instead. */}
        <div><button className={pill.quiet} onClick={() => mode === "private" ? setLinkOpen(true) : copy(payLink, "Pay link")}><LinkSimple size={16} weight="bold" aria-hidden />{mode === "private" ? "Make a pay link" : "Copy my pay link"}</button></div>
      </>
    ) : <p className={ui.line}>No payments yet. Money that lands shows here.</p>;
    const who = account && <>
      <button type="button" className={ui.ghost} onClick={() => copy(account, "Address")} aria-label={`Copy your address ${account}`} title="Copy your address">{short(account)}</button>
      <button type="button" className={ui.iconBtn} onClick={signOut} aria-label="Sign out" title="Sign out"><SignOut size={18} aria-hidden /></button>
    </>;
    const model = account && view ? toModel(view, on, prices, {
      play,
      on: { addMoney: () => setAddOpen(true), send: () => setSendOpen(true), payLink: () => setLinkOpen(true), editRule: () => setRuleOpen(true), stock: setStockOpen, apps: on ? () => setAppsOpen(true) : undefined },
      foot: <><span className="narrow-only"><InstallButton className={pill.quiet}>Add Nest to your home screen</InstallButton></span><SiteFooter /></>,
      mix: on && held > 0 ? { label: gap < 1 ? "On target" : `${gap.toFixed(0)} points off your mix`, open: () => setMixOpen(true) } : undefined,
      header: { right: <><span className="wide-only"><InstallButton className={ui.ghost} /></span>{who}</>, nav: <></> },
      slots: {
        notices: loadFailed ? <LiveNotice tone="warning" title="Unable to refresh. Showing what loaded last." action={<button className={ui.ghost} onClick={() => load(account)}>Retry</button>} /> : undefined,
        stocks: view.holdings.length > 0 ? <PnlCard rows={view.holdings} /> : undefined,
        emptyStocks: <p className={ui.line}>{on ? "Your rule buys them about a minute after USDC lands." : "Set your rule and the next payment buys them."}</p>,
        emptyPay: noPayments, emptyActivity: <p className={ui.line}>Payments, buys and sales show here.</p>,
      },
    }, retry) : null;
    return (
      <TipProvider><Theme.Provider value={liveTheme(dark)}>
        {model && setup === "done" ? <LiveApp model={model} dark={dark} onFlip={flip} /> : (
          <LiveShell dark={dark} onFlip={flip} header={{ right: <>{who}</>, nav: <></> }} foot={ready && <SiteFooter />}>
            {account && (!view || setup === "unknown") ? ( // the account is loading, or not yet known to be new
              <main id="content" tabIndex={-1}>
                {loadFailed ? <div className={ui.line} style={{ maxWidth: 560, margin: "24px auto", padding: "0 14px" }}><LiveNotice tone="warning" title="Unable to load your account. Check your connection." action={<button className={ui.ghost} onClick={() => load(account)}>Retry</button>} /></div>
                  : <LiveSkeleton />}
              </main>
            ) : ready && (
              <Setup theme="" onDone={endSetup} real={{
                address: account ?? undefined, wallet: "Base Account", rule: model?.rule ?? null, balance: view?.usdc ?? 0, funded,
                alerts: !view ? false : view.telegram ? view.telegram.linked : null, busy: signingIn,
                notice: embedded ? <LiveNotice tone="warning" title="This app's browser can't connect a wallet." action={<button className={ui.ghost} onClick={openOutside}>Open in {phone ?? "your browser"}</button>} />
                  : phone && !account ? <button className={pill.quiet} onClick={openOutside}>Trouble connecting? Open in {phone}</button> : undefined,
                onConnect: headerSignIn, onRule: () => setRuleOpen(true), onAddMoney: () => setAddOpen(true), onAlerts: () => setAlertsOpen(true), onSkip: endSetup,
              }} />
            )}
          </LiveShell>
        )}
        {account && view && <>
          <StockSheet position={view.holdings.find((s) => s.ticker === stockOpen) ?? null} market={pulse?.prices.find((m) => m.ticker === stockOpen)} onClose={() => setStockOpen(null)}
            sell={{ account, onSold: () => load(account), sign: async (o) => (await spendPermissions()).requestSpendPermission({
              account, spender: o.spender as Hex, token: o.token as Hex, chainId: 8453, allowance: BigInt(o.allowance), periodInDays: 1,
              start: new Date(o.start * 1000), end: new Date(o.end * 1000), salt: o.salt, extraData: o.extraData as Hex, provider: (await provider()) as never }) }} />
          {targets && <MixSheet open={mixOpen} onClose={() => setMixOpen(false)} values={values} targets={targets} selling={view.selling} onSelling={selling} />}
        </>}
        {account && view && (
          <RuleSheet open={ruleOpen} onClose={() => setRuleOpen(false)} theme={liveTheme(dark)} real={{
            saved: view.rule && view.permission ? { ...ruleOf(view.rule), settled: !!view.rule.settled } : null,
            expired,
            start: carriedMix(on),
            presets: LIMITS,
            spent: view.week?.spent ?? 0,
            wait: settleWait(pulse?.settleSeconds),
            unavailable,
            sign: async (r) => {
              try { await allow({ keep: r.keep, picked: Object.keys(r.weights), weights: r.weights, limit: r.limit, settled: r.settled }); } catch (e) { toast(walletError(e)); throw e; }
              sessionStorage.removeItem("nest.try");
              if (location.search.includes("basket=")) history.replaceState(null, "", location.pathname); // the shared mix is now the rule
            },
            turnOff: async () => { try { toast((await turnOff()) || "Rule turned off. Nothing new will be invested."); } catch (e) { toast(walletError(e)); throw e; } },
            copyMix: (w) => copy(`${location.origin}/?basket=${Object.entries(w).map(([t, n]) => `${t}:${n}`).join()}`, "Basket link"),
            extra: (r) => <Rehearsal rule={{ keep: r.keep, picked: Object.keys(r.weights), weights: r.weights, limit: r.limit }} amount={100} account={account} spent={view.week?.spent} unavailable={unavailable} />,
          }} />
        )}
        {account && view && <>
          <AddMoneySheet open={addOpen} onClose={() => setAddOpen(false)} theme={liveTheme(dark)} real={{
            address: account,
            privately: on && privateLinksOn ? () => { setAddOpen(false); pickMode("private"); setLinkOpen(true); } : undefined,
            note: <>
              <p>{on ? `Invested ${view.rule!.settled ? settleWait(pulse?.settleSeconds) : "about a minute"} after it lands.` : "Money that lands before your rule is on stays as USDC."}</p>
              {on && <LiveNotice title="Sending from Binance, Bybit or another exchange">
                <ol>
                    <li>Open Withdraw and choose USDC.</li>
                    <li>Paste your Nest address (copy it above).</li>
                    <li>Choose the <strong>Base</strong> network. Not Ethereum, BNB Chain or Tron.</li>
                    <li>Send at least {least} first.</li>
                  </ol>
              </LiveNotice>}
            </>,
          }} />
          <SendSheet open={sendOpen} onClose={() => setSendOpen(false)} theme={liveTheme(dark)} real={{
            assets: [{ id: "USDC", label: "USDC", max: Math.floor(view.usdc * 100) / 100, decimals: 2 }, ...view.holdings.filter((s) => s.units > 0).map((s) => ({ id: s.ticker, label: `${s.ticker}c`, max: s.units, decimals: 8 }))],
            check: (to) => !isAddress(to) ? "Enter a Base address that starts with 0x." : to.toLowerCase() === account ? "That is this wallet." : undefined,
            fee: (asset) => asset === "USDC" ? "Paid by Base Pay" : eth === 0n ? NO_ETH : "A little ETH on Base, from this wallet",
            send: async (a) => {
              try { await sendAsset({ account: account as Hex, asset: a.asset, amount: a.amount, to: a.to as Hex, sendTx: async (tx) => (await provider()).request({ method: "eth_sendTransaction", params: [tx] }) }); } catch (e) { toast(walletError(e)); throw e; }
              load(account);
            },
          }} />
          <PayLinkSheet open={linkOpen} onClose={() => setLinkOpen(false)} theme={liveTheme(dark)} real={{
            address: account, url: payLink, mode, onMode: pickMode,
            privateLinks: privateLinksOn ? <PrivateLinks account={account as `0x${string}`} live={!!pulse?.privatePay} /> : undefined,
            off: on ? undefined : <>
              <p>Money that lands before your rule is on stays as USDC.</p>
              <button className={pill.quiet} onClick={() => { setLinkOpen(false); setRuleOpen(true); }}><SlidersHorizontal size={18} weight="bold" aria-hidden />Set your rule</button>
            </>,
          }} />
        </>}
        {view && on && (
          <Seats account={account as `0x${string}`} skillUrl={process.env.NEXT_PUBLIC_BANKR_SKILL_URL} bankr ready={!!view.permission?.approved} /* the skill reads the rule from Base: approved there at Nest's first buy */
            sendTx={async (tx) => (await provider()).request({ method: "eth_sendTransaction", params: [tx] })} open={appsOpen} onClose={() => setAppsOpen(false)}
            telegram={view.telegram ? { linked: view.telegram.linked, onConnect: () => telegram("connect"), onDisconnect: async () => { await telegram("disconnect"); } } : undefined} />
        )}
        {view?.telegram && (
          <LiveSheet open={alertsOpen} onClose={() => setAlertsOpen(false)} title="Alerts on Telegram">
            <TelegramSeat linked={view.telegram.linked} onConnect={() => telegram("connect")} onDisconnect={async () => { await telegram("disconnect"); }} />
          </LiveSheet>
        )}
        {outsideSheet}
        <Toaster />
      </Theme.Provider></TipProvider>
    );
  }

  // ── /: the landing told by one payment (design/directions/one-payment.tsx), with the real sign-in, header and footer ──────
  const connect = async () => {
    if (account) return location.assign(`/app${location.search}`);
    setSigningIn(true);
    try { await enter(); } catch (e) { if (!(e instanceof Elsewhere)) toast(walletError(e)); } finally { setSigningIn(false); }
  };
  const open = account || !ready ? <a className={ui.connect} href="/app" onClick={toApp}>Open app</a>
    : <button className={ui.connect} onClick={connect} disabled={signingIn}>Connect wallet</button>;
  return (
    <TipProvider><Theme.Provider value={liveTheme(dark)}>
      <OnePayment dark={dark} onFlip={flip}
        cta={{ label: account ? "Open app" : "Connect wallet", onClick: connect, busy: signingIn, note: "Sign in with a Base Account passkey. Nothing to install." }}
        header={{ nav: <><a href="#how">How it works</a><a href="#stocks">Stocks</a><a href="#safety">Safety</a></>, right: <><span className="wide-only"><InstallButton className={ui.ghost} /></span>{open}</> }}
        foot={ready && <SiteFooter />} />
      {outsideSheet}
      <Toaster />
    </Theme.Provider></TipProvider>
  );
}
