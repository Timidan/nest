"use client";

// The account parts the app renders around the approved screens: footer, gain card, rebalance sheet, connected apps.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowsLeftRight, Copy,
} from "@phosphor-icons/react";
import { driftBps, plan, weightsOf } from "../../skills/nest/scripts/lib/engine.mjs";
import { copy, Money, toast, walletError, type Step } from "./ui";
import { Hint, Logo } from "./design/directions/shared";
import { LiveSheet, pill } from "./design/directions/parts";
import d from "./design/directions/d4.module.css";
import a from "./app-parts.module.css";
import { PICKABLE, WEIGHT_DEFAULT, WEIGHT_MAX, WEIGHT_MIN } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";
import { AGENTS, AGENTS_FROM, agentsAbi, publicClient } from "@/lib/chain";
import { encodeFunctionData, getAddress, isAddress, type Hex } from "viem";

/** How long a rule that waits for Base to settle takes to buy: the usual minute, plus the lag Base's safe block is running at now. */
export const settleWait = (seconds?: number | null) => (seconds ? `about ${Math.max(2, Math.round((60 + seconds) / 60))} minutes` : "a few minutes");
// keep in %, limit in whole dollars, weights relative; settled: wait for Base to settle a payment before buying it
export type RuleDraft = { keep: number; picked: string[]; weights?: Record<string, number>; limit: number; settled?: boolean };
export type PayState = "investing" | "invested" | "kept" | "landed" | "failed" | "rebalancing" | "rebalanced" | "unchanged" | "selling" | "sold" | "unsold";
export type { Step };
/** A payment's own numbers, in dollars and whole units: what arrived, from whom, and each buy made (or planned) from it. */
export type Parts = { received: number; from: string; legs: { ticker: string; usd: number; units: number }[] };
export type Payment = { id: string; state: PayState; line: string; amount?: number; rest?: string; at: number; tickers?: string[]; steps: Step[]; note?: string; retry?: boolean; agent?: "bankr"; parts?: Parts };
export type Holding = { ticker: string; units: number; paid?: number; bought?: number; now?: number }; // paid: the cost of `bought`, the units Nest bought still held
/** What the units Nest bought are worth now, at the holding's price. */
export const boughtNow = (h: Holding) => h.now !== undefined && h.bought ? (h.now * h.bought) / h.units : undefined;
export type Week = { spent: number; cap: number }; // dollars invested in the last 7 days, and the most allowed in any 7 days
export type Prices = Record<string, number>; // ticker -> USD, from the stock's pool on Base
/** Selling to rebalance: the live sell limits (tokens a week each), whether older ones are still being cancelled on chain, and whether a rebalance was asked for. null: not deployed yet. */
export type Selling = { limits: { ticker: string; units: number; end: number }[]; cancelling: boolean; asked: boolean } | null;
export type SellingAction = "allow" | "stop" | "now";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const nameOf = (t: string) => STOCKS.find((s) => s.ticker === t)?.name ?? t;
const shortName = (t: string) => nameOf(t).replace(/,? (Inc\.?|Corporation|PBC|Corp\.?)$/i, "");

/** A mix shared as a link, `?basket=NVDA:3,ANT:1`. Only stocks Nest can buy, weights clamped; it fills the rule, nothing more. */
export function basketFrom(search: string): { picked: string[]; weights: Record<string, number> } | null {
  const raw = new URLSearchParams(search).get("basket");
  if (!raw) return null;
  const entries = new Map(raw.split(",").map((p) => p.split(":")).filter(([t]) => PICKABLE.includes(t?.toUpperCase()))
    .map(([t, n]) => [t.toUpperCase(), Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(Number(n)) || WEIGHT_DEFAULT))]));
  return entries.size ? { picked: [...entries.keys()], weights: Object.fromEntries(entries) } : null;
}

/** The foot of every page. */
export function SiteFooter() {
  return (
    <footer className={a.site}>
      <p>Not available to US persons. Stock tokens are issued by Coinbase and are not the shares themselves: no shareholder rights, such as voting. Unaudited software. Not investment advice.</p>
      <nav aria-label="About Nest">
        <a href="https://github.com/Timidan/nest" target="_blank" rel="noopener noreferrer">Source code</a>
        <a href="https://x.com/Timidan_x" target="_blank" rel="noopener noreferrer">Updates on X</a>
        <a href="/terms">Terms and privacy</a>
      </nav>
    </footer>
  );
}

/**
 * Stocks against keeping the same money as USDC: what the stock bought so far cost, what it is worth now at the pools'
 * prices, and the difference, in total and per stock. Only stock Nest bought counts (its cost is known).
 */
export function PnlCard({ rows }: { rows: Holding[] }) {
  const bought = rows.filter((h) => h.paid && boughtNow(h) !== undefined).map((h) => ({ ...h, now: boughtNow(h) }));
  if (!bought.length) return null;
  const paid = bought.reduce((s, h) => s + h.paid!, 0), now = bought.reduce((s, h) => s + h.now!, 0), diff = now - paid;
  const up = diff >= 0, pct = paid ? (diff / paid) * 100 : 0;
  const money = (n: number) => { const a = Math.abs(n); return `${n < 0 ? "−" : "+"}$${a < 0.01 && a > 0 ? a.toFixed(4) : a.toFixed(2)}`; };
  const max = Math.max(paid, now);
  return (
    <section className={`${d.card} ${a.gain}`} aria-labelledby="pnl-title">
      <div className={d.cardHead}><h2 id="pnl-title">{up ? "You’re up" : "You’re down"}, against keeping it in USDC</h2></div>
      <div className={a.gainBody}>
        <div className={a.gainSum}>
          <p className={`${a.gainFig} ${up ? a.up : a.down}`}>
            <span>{diff < 0 ? "−" : "+"}$<Money value={Math.abs(diff)} digits={Math.abs(diff) > 0 && Math.abs(diff) < 0.01 ? 4 : 2} /></span>
            <small>{`${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%`}</small>
          </p>
          <div className={a.bars}>
            <span>Kept as USDC</span><span className={a.bar} data-kept><i style={{ width: `${(paid / max) * 100}%` }} /></span><b>{usd(paid)}</b>
            <span>In stocks now</span><span className={a.bar} data-now><i style={{ width: `${(now / max) * 100}%` }} /></span><b>{usd(now)}</b>
          </div>
        </div>
        <ul className={a.gainRows}>
          {bought.map((h) => {
            const d = h.now! - h.paid!, p = (d / h.paid!) * 100, tone = d >= 0 ? a.up : a.down;
            return (
              <li key={h.ticker}>
                <span className={a.who}><Logo t={h.ticker} size={28} /><span>{shortName(h.ticker)}</span></span>
                <span className={tone}>{money(d)}</span>
                <span className={tone}>{`${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(2)}%`}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/**
 * Back to your mix: each stock's share against the rule's target, and where new pay goes first (the operator buys the
 * stocks furthest below target with each payment: the engine's invest plan, the same one the Bankr skill runs). With
 * selling allowed, Nest also sells what is over target once a week to buy what is under (NestRebalancer).
 */
/** How far the stocks held are from the rule's mix, in points: the engine's measure, the same as the Bankr skill's. */
export const mixGap = (values: Record<string, number>, targets: Record<string, number>) => driftBps(values, targets) / 100;
export function MixSheet({ open, onClose, values, targets, selling, onSelling }: { open: boolean; onClose: () => void; values: Record<string, number>; targets: Record<string, number>; selling?: Selling; onSelling?: (what: SellingAction) => Promise<string | void> }) {
  const now = weightsOf(values, targets);
  const behind = plan({ values, cash: 0, targets, mode: "invest", minTrade: 1e-6 }).wants.sort((a, b) => b.usd - a.usd); // every gap, however small
  const [busy, setBusy] = useState<SellingAction | null>(null);
  const act = async (what: SellingAction) => {
    setBusy(what);
    try { const said = await onSelling?.(what); if (said) toast(said); } catch (e) { toast(walletError(e)); } finally { setBusy(null); }
  };
  // Held picks Nest may not sell yet: after a rebalance buys a new stock, it can be added under the same mix.
  const unlisted = selling ? Object.keys(targets).filter((t) => (values[t] ?? 0) > 0 && !selling.limits.some((l) => l.ticker === t)) : [];
  const wallet = "Waiting for your wallet";
  // Allowing selling is the sheet's one blue action, so it sits in the foot; the rest of selling is managed in place.
  const allow = !!selling && !selling.cancelling && !selling.limits.length;
  const selling_ = selling === undefined ? null : !selling ? (
    <p className={a.muted}>Nest can also sell what is over target to buy what is under, once its rebalancer is deployed.</p>
  ) : selling.cancelling ? (
    <p className={a.muted}>Cancelling your earlier sell limits on Base. You can allow selling again in a few minutes.</p>
  ) : selling.limits.length ? (
    <>
      <div className={`${a.mix} ${a.limits}`}>
        <p className={a.mixHead}><span>Nest may sell</span><span>A week, at most</span></p>
        <ul>
          {selling.limits.map((l) => (
            <li key={l.ticker}><span className={a.who}><Logo t={l.ticker} size={28} /><span>{shortName(l.ticker)}</span></span><span>{l.units.toFixed(5)} {l.ticker}c</span></li>
          ))}
        </ul>
      </div>
      <p className={a.muted}>Once a week Nest sells some of what is over target and buys what is under with it, in one transaction checked against Chainlink prices. Never to cash. Limits reset every 7 days and end {new Date(Math.min(...selling.limits.map((l) => l.end))).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.</p>
      <div className={a.actions}>
        <button type="button" className={`${pill.quiet} ${a.quiet}`} disabled={!!busy || selling.asked} onClick={() => act("now")}>
          {busy !== "now" && <ArrowsLeftRight size={18} weight="bold" aria-hidden />}{busy === "now" ? wallet : selling.asked ? "Asked, checking soon" : "Rebalance now"}
        </button>
        {unlisted.length > 0 && <button type="button" className={`${pill.quiet} ${a.quiet}`} disabled={!!busy || !onSelling} onClick={() => act("allow")}>{busy === "allow" ? wallet : `Allow ${unlisted.map(shortName).join(", ")} too`}</button>}
        <button type="button" className={`${pill.quiet} ${a.quiet}`} disabled={!!busy} onClick={() => act("stop")}>{busy === "stop" ? wallet : "Stop selling"}</button>
      </div>
    </>
  ) : (
    <p className={a.muted}>Let Nest also sell what is over target, up to a quarter of each stock a week, to buy what is under. Your wallet asks once for each stock you hold.</p>
  );
  return (
    <LiveSheet open={open} onClose={onClose} title="Back to your mix" foot={allow ? (
      <button type="button" className={`${pill.main} ${a.main} ${a.wide}`} disabled={!!busy || !onSelling} onClick={() => act("allow")}>{busy === "allow" ? wallet : "Allow selling"}</button>
    ) : undefined}>
      <div className={a.mix}>
        <p className={a.mixHead}><span>Stock</span><span>Now</span><span>Target</span></p>
        <ul>
          {Object.keys(targets).map((t) => (
            <li key={t}>
              <span className={a.who}><Logo t={t} size={28} /><span>{shortName(t)}</span></span>
              <span>{(now[t] * 100).toFixed(0)}%</span>
              <span>{(targets[t] * 100).toFixed(0)}%</span>
            </li>
          ))}
        </ul>
      </div>
      {behind.length
        ? <p className={a.muted}>Your next payments go to {behind.map((w) => `${shortName(w.ticker)} (${w.usd < 0.01 ? "under a cent" : usd(w.usd)} behind)`).join(", ")} first.</p>
        : <p className={a.muted}>Every stock is at its target.</p>}
      {selling_ && <section className={a.section} aria-labelledby="mix-selling"><h3 id="mix-selling">Selling to rebalance</h3>{selling_}</section>}
    </LiveSheet>
  );
}

type SendTx = (tx: { from: Hex; to: Hex; data: Hex }) => Promise<unknown>;
type TelegramLink = { linked: boolean; onConnect: () => Promise<string>; onDisconnect: () => Promise<void> };
/** The agent this Nest wallet approved on NestAgents (latest AgentSet with rights), read from Base in 50,000-block steps, eight at a time. */
async function seatedAgent(account: Hex): Promise<Hex | null> {
  const tip = await publicClient.getBlockNumber(), steps: [bigint, bigint][] = [], last = new Map<Hex, number>();
  for (let from = AGENTS_FROM; from <= tip; from += 50_000n) steps.push([from, from + 49_999n < tip ? from + 49_999n : tip]);
  for (let i = 0; i < steps.length; i += 8) // in order, so a later AgentSet overrides an earlier one
    for (const logs of await Promise.all(steps.slice(i, i + 8).map(([fromBlock, toBlock]) => publicClient.getLogs({ address: AGENTS!, event: agentsAbi[2], args: { account }, fromBlock, toBlock }))))
      for (const l of logs) last.set(l.args.agent!, l.args.rights!);
  return [...last].reverse().find(([, r]) => r > 0)?.[0] ?? null;
}

/**
 * Connected apps: what is plugged into this Nest, one row each: its name (what it may do is the name's tooltip), its state
 * as a word, and one action. Bankr is the first agent seat: once this wallet approves a Bankr wallet on Base, that agent
 * can buy this Nest's picks with its USDC. Telegram is the alerts seat.
 */
export function Seats({ account, skillUrl, sendTx, bankr, ready = true, telegram, open, onClose }: { account: Hex; skillUrl?: string; sendTx?: SendTx; bankr: boolean; ready?: boolean; telegram?: TelegramLink; open: boolean; onClose: () => void }) {
  const [agent, setAgent] = useState<Hex | null | undefined>(undefined); // undefined: not read yet, so never shown as empty
  const [unread, setUnread] = useState(false); // Base did not answer: said so, with a retry, never shown as Off
  const live = !!(AGENTS && sendTx);
  const read = () => { setUnread(false); seatedAgent(account).then(setAgent, () => { setAgent(undefined); setUnread(true); }); };
  useEffect(() => { if (live) read(); }, [account, live]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <LiveSheet open={open} onClose={onClose} title="Connected apps" center persistent>
      <div className={a.apps}>
        {bankr && <BankrSeat account={account} skillUrl={skillUrl} sendTx={live ? sendTx : undefined} agent={agent} setAgent={setAgent} unread={unread} retry={read} ready={ready} />}
        {telegram && <TelegramSeat {...telegram} />}
      </div>
    </LiveSheet>
  );
}

/** One connected app: logo, name with what it may do as a tooltip, its state as a word, one action, and any steps it opened. */
function AppRow({ id, logo, name, about, state, tone, action, children }: { id: string; logo: string; name: string; about: React.ReactNode; state: React.ReactNode; tone?: "on" | "wait"; action?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className={a.app} aria-labelledby={id}>
      <Logo t={logo} size={36} />
      <div className={a.appName}>
        <h3 id={id}><Hint label={about}>{name}</Hint></h3>
        <span className={a.state} data-on={tone === "on" || undefined} data-wait={tone === "wait" || undefined} role="status">{state}</span>
      </div>
      {action}
      <AnimatePresence initial={false}>
        {children && <motion.div key="more" className={a.appMore} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 420, damping: 34 }}>{children}</motion.div>}
      </AnimatePresence>
    </section>
  );
}

/** The Bankr seat: approve a Bankr wallet on Base (one wallet transaction), or remove it. Until seats are live, the line to copy. */
function BankrSeat({ account, skillUrl, sendTx, agent, setAgent, unread, retry, ready }: { account: Hex; skillUrl?: string; sendTx?: SendTx; agent: Hex | null | undefined; setAgent: (a: Hex | null) => void; unread: boolean; retry: () => void; ready: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const line = skillUrl ? `install the nest skill from ${skillUrl} and connect it to my Nest ${account}` : "";
  const set = async (who: Hex, rights: number) => {
    setBusy(true);
    try {
      await sendTx!({ from: account, to: AGENTS!, data: encodeFunctionData({ abi: agentsAbi, functionName: "setAgent", args: [who, rights] }) });
      let seen = false;
      for (let i = 0; i < 20 && !seen; i++) { // until Base shows it
        seen = (await publicClient.readContract({ address: AGENTS!, abi: agentsAbi, functionName: "rightsOf", args: [account, who] }).catch(() => -1)) === rights;
        if (!seen) await new Promise((r) => setTimeout(r, 1500));
      }
      if (!seen) { toast("Sent. Base has not shown it yet; this updates once it does."); setTimeout(retry, 15_000); return; }
      setAgent(rights ? who : null); setText(""); setAdding(false);
      toast(rights ? "Bankr is connected. It can buy your picks with this Nest’s USDC." : "Bankr is removed. That wallet can no longer buy for this Nest.");
    } catch (e) { toast(walletError(e)); } finally { setBusy(false); }
  };
  const valid = isAddress(text.trim()) && text.trim().toLowerCase() !== account.toLowerCase();
  const copyLine = <button type="button" className={`${pill.quiet} ${a.quiet}`} disabled={!line} onClick={() => copy(line, "Bankr line")}><Copy size={18} aria-hidden />{line ? "Copy line" : "Soon"}</button>;
  const state = unread ? "Not read from Base" : agent ? <Hint plain label={`Bankr wallet ${short(agent)}`}>Connected</Hint> : agent === null || !sendTx ? "Not connected" : "Checking";
  const action = unread ? <button type="button" className={`${pill.quiet} ${a.quiet}`} onClick={retry}>Try again</button>
    : !sendTx ? copyLine
    : agent ? <button type="button" className={`${pill.quiet} ${a.quiet}`} disabled={busy} onClick={() => set(agent, 0)}>{busy ? "Removing…" : "Remove"}</button>
    : agent === null && !adding ? <button type="button" className={`${pill.main} ${a.main}`} onClick={() => setAdding(true)}>Connect</button>
    : null;
  return (
    <AppRow id="app-bankr" logo="BANKR" name="Bankr agent" state={state} tone={agent ? "on" : sendTx && agent === undefined && !unread ? "wait" : undefined} action={action}
      about="Can buy your picks with this Nest’s USDC: the stock lands here and Bankr pays the gas. Can’t send money anywhere else, buy other stocks, or sell.">
      {sendTx && agent === null && adding && (
        <form className={a.form} onSubmit={(e) => { e.preventDefault(); if (valid) set(getAddress(text.trim()), 1); }}>
          <div className={a.step}><span>Copy this line into Bankr</span>{copyLine}</div>
          <label className={a.field}>
            <span>Your Bankr wallet on Base</span>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck={false} autoFocus />
          </label>
          {!ready && <p className={a.note}>Bankr starts buying once your rule is on Base, which happens with Nest’s first buy.</p>}
          <div className={a.formActs}>
            <button type="button" className={a.textBtn} onClick={() => setAdding(false)}>Cancel</button>
            <button className={`${pill.main} ${a.main}`} disabled={!valid || busy}>{busy ? "Approving…" : "Approve Bankr"}</button>
          </div>
        </form>
      )}
    </AppRow>
  );
}

/**
 * The Telegram seat: Nest's bot tells this chat when money lands, is invested or is rebalanced. Connect signs a free
 * message and returns a one-time link to the bot; opening it and pressing Start links the chat.
 */
export function TelegramSeat({ linked, onConnect, onDisconnect }: TelegramLink) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch (e) { toast(walletError(e)); } finally { setBusy(false); } };
  const state = busy ? "Check your wallet" : linked ? "Connected" : url ? "Press Start in Telegram" : "Not connected";
  const action = linked ? <button type="button" className={`${pill.quiet} ${a.quiet}`} disabled={busy} onClick={() => run(async () => { await onDisconnect(); setUrl(null); })}>Disconnect</button>
    : url ? <a className={`${pill.main} ${a.main}`} href={url} target="_blank" rel="noopener noreferrer">Open Telegram</a>
    : <button type="button" className={`${pill.main} ${a.main}`} disabled={busy} onClick={() => run(async () => setUrl(await onConnect()))}>Connect</button>;
  return <AppRow id="app-telegram" logo="TELEGRAM" name="Telegram alerts" about="A message when USDC lands, when it is invested and when your mix rebalances." state={state} tone={linked && !busy ? "on" : url || busy ? "wait" : undefined} action={action} />;
}

/** A rule's picks as target shares (its relative weights, 5 when unset), the way the operator plans buys. */
export const ruleTargets = (rule: RuleDraft) => { const total = rule.picked.reduce((s, t) => s + (rule.weights?.[t] ?? WEIGHT_DEFAULT), 0); return Object.fromEntries(rule.picked.map((t) => [t, (rule.weights?.[t] ?? WEIGHT_DEFAULT) / total])); };
