import { NextResponse } from "next/server";
import { isAddress, type Hex } from "viem";
import { BASESCAN, erc20Abi, mayJoin, POOL, publicClient, REBALANCER, SPM, spmAbi, USDC } from "@/lib/chain";
import { accountCache, getDb, MAX_TRIES, weekSpend } from "@/lib/db";

import { holdingsOf } from "@/lib/holdings";
import { averageCost, PICKABLE } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";

// One account as the app shows it: rule, live permission, payments, and holdings read from chain.
export const dynamic = "force-dynamic";
const FRESH_MS = 5_000, PER_MINUTE = 1_200; // one answer per address every 5 s; a ceiling on how many are built a minute
let minute = 0, built = 0;

const usd = (n: number) => `$${(n / 1e6).toFixed(2)}`;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const tickerOf = (token: string) => STOCKS.find((s) => s.token.toLowerCase() === token.toLowerCase())?.ticker ?? "?";
type Delivered = { stock: string; usdcIn: string; stockOut: string }[];
type Row = { tx_hash: string; log_index: number; from_address: string; amount: number; at: number; status: string | null; attempts: number | null; usdc_in: number | null; legs: string | null; reason: string | null; inv_tx: string | null; delivered: string | null };

export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address")?.toLowerCase();
  if (!address || !isAddress(address)) return NextResponse.json({ error: "Give an address." }, { status: 400 });
  const hit = accountCache.get(address);
  if (hit && Date.now() - hit.at < FRESH_MS) return NextResponse.json(hit.body);
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) { minute = now; built = 0; if (accountCache.size > 5_000) accountCache.clear(); }
  if (++built > PER_MINUTE) return NextResponse.json({ error: "Nest is busy. Try again in a moment." }, { status: 429 });
  const db = getDb();

  const rule = db.prepare("SELECT keep_bps, stocks, weights, weekly_cap, settled FROM rules WHERE account = ?").get(address) as { keep_bps: number; stocks: string; weights: string | null; weekly_cap: number; settled: number } | undefined;
  const perm = db.prepare("SELECT hash, permission, signature, approved_tx FROM permissions WHERE account = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1").get(address) as
    { hash: string; permission: string; signature: string; approved_tx: string | null } | undefined;
  const rows = db.prepare(`SELECT d.tx_hash, d.log_index, d.from_address, d.amount, d.at, i.status, i.attempts, i.usdc_in, i.legs, i.reason, i.tx_hash AS inv_tx, i.delivered
    FROM deposits d LEFT JOIN investments i ON i.deposit_tx = d.tx_hash AND i.deposit_log = d.log_index
    WHERE d.account = ? ORDER BY d.block_number DESC, d.log_index DESC LIMIT 30`).all(address) as Row[];

  const busy = !!db.prepare("SELECT 1 FROM investments WHERE account = ? AND status IN ('pending', 'sent')").get(address);
  // Each payment as the app shows it: a one-line summary and the steps it went through, with their transactions.
  const payments = rows.map((r) => {
    const sender = `from ${r.from_address === POOL?.toLowerCase() ? "a private link" : short(r.from_address)}`; // never which link
    const from = `${usd(r.amount)} ${sender}`;
    const delivered = (r.delivered ? JSON.parse(r.delivered) : []) as Delivered;
    const legs = (r.legs ? JSON.parse(r.legs) : []) as { ticker: string; usdcIn: number }[];
    const invest = r.usdc_in ?? 0;
    const landed = { label: "Landed in your wallet", detail: from, state: "done", link: `${BASESCAN}/tx/${r.tx_hash}` };
    const split = { label: "Split by your rule", detail: `Keep ${usd(r.amount - invest)} · invest ${usd(invest)}`, state: "done" };
    // The same payment as numbers, in dollars and whole units, for the screens that draw it: what arrived, from whom, and
    // each buy (what a confirmed buy brought, or what a buy still on its way is planned to spend).
    const bought = r.status === "confirmed" ? delivered.map((d) => ({ ticker: tickerOf(d.stock), usd: Number(d.usdcIn) / 1e6, units: Number(d.stockOut) / 1e8 }))
      : r.status === "pending" || r.status === "sent" ? legs.map((l) => ({ ticker: l.ticker, usd: l.usdcIn / 1e6, units: 0 })) : [];
    const base = { id: `${r.tx_hash}:${r.log_index}`, at: r.at, parts: { received: r.amount / 1e6, from: r.from_address === POOL?.toLowerCase() ? "A private link" : short(r.from_address), legs: bought } };
    if (r.status === "confirmed") {
      const bought = delivered.map((d) => `${(Number(d.stockOut) / 1e8).toFixed(5)} ${tickerOf(d.stock)}c`).join(", ");
      return { ...base, state: "invested", line: `${usd(invest)} into ${delivered.length} stock${delivered.length === 1 ? "" : "s"}`, amount: invest, rest: `into ${delivered.length} stock${delivered.length === 1 ? "" : "s"}`, tickers: delivered.map((d) => tickerOf(d.stock)),
        steps: [landed, split, { label: "Bought on Aerodrome", detail: bought, state: "done", link: `${BASESCAN}/tx/${r.inv_tx}` }, { label: "Stock in your wallet", state: "done" }] };
    }
    if (r.status === "pending" || r.status === "sent")
      return { ...base, state: "investing", line: `${usd(invest)} into ${legs.length} stock${legs.length === 1 ? "" : "s"}`, amount: invest, rest: `into ${legs.length} stock${legs.length === 1 ? "" : "s"}`, tickers: legs.map((l) => l.ticker),
        steps: [landed, split, { label: "Buying on Aerodrome", detail: "Checked against the Chainlink price first", state: "doing", link: r.inv_tx ? `${BASESCAN}/tx/${r.inv_tx}` : undefined }] };
    if (r.status === "skipped" || r.status === "failed")
      return { ...base, state: r.status === "skipped" ? "kept" : "failed", line: r.reason ?? "Kept as USDC", note: "Nothing was spent on this payment.",
        retry: r.status === "failed" && !!perm && (r.attempts ?? 0) < MAX_TRIES, // see /api/retry
        steps: [landed, { label: "Not invested", detail: r.reason ?? undefined, state: "skipped" }] };
    // Not planned yet, and the reason is said: one payment is bought at a time, and a rule can ask to wait for Base.
    const waiting = !perm ? null : busy ? "Waiting for an earlier payment to finish" : rule?.settled || r.from_address === POOL?.toLowerCase() ? "Waiting for Base to settle it" : null; // pool payouts always wait (operator.ts)
    return { ...base, state: "landed", line: from, amount: r.amount, rest: sender, steps: waiting ? [landed, { label: waiting, state: "doing" }] : [landed] };
  });

  // Rebalances (sales toward the mix, through NestRebalancer) sit in the same list as payments, by time.
  type Reb = { memo: string; ticker: string; units: number; buys: string; status: string; reason: string | null; proceeds: number | null; delivered: string | null; tx_hash: string | null; created_at: number };
  const rebs = db.prepare("SELECT memo, ticker, units, buys, status, reason, proceeds, delivered, tx_hash, created_at FROM rebalances WHERE account = ? ORDER BY created_at DESC LIMIT 30").all(address) as Reb[];
  const moves = rebs.map((r) => {
    const sold = `${(r.units / 1e8).toFixed(5)} ${r.ticker}c`, base = { id: `rebalance:${r.memo}`, at: r.created_at };
    const link = r.tx_hash ? `${BASESCAN}/tx/${r.tx_hash}` : undefined;
    if (r.status === "done" && !r.delivered) // went through, carried by a transaction Nest has no receipt for: no amounts to show
      return { ...base, state: "rebalanced", line: "Rebalanced on Base; the details are not available here", tickers: [r.ticker],
        steps: [{ label: "Went through on Base", detail: "Nest could not read what it sold and bought", state: "done" }] };
    if (r.status === "done") {
      const got = JSON.parse(r.delivered!) as Delivered, to = got.map((d) => tickerOf(d.stock));
      return { ...base, state: "rebalanced", line: `Sold ${sold}, bought ${to.join(", ")}`, amount: r.proceeds ?? 0, rest: `from ${r.ticker} to ${to.join(", ")}`, tickers: [r.ticker, ...to],
        steps: [{ label: "Sold what was over target", detail: `${sold} for ${usd(r.proceeds ?? 0)}`, state: "done", link },
          { label: "Bought what was under", detail: got.map((d) => `${(Number(d.stockOut) / 1e8).toFixed(5)} ${tickerOf(d.stock)}c`).join(", "), state: "done", link },
          { label: "Stock in your wallet", state: "done" }] };
    }
    if (r.status === "pending" || r.status === "sent") {
      const to = (JSON.parse(r.buys) as { ticker: string }[]).map((b) => b.ticker);
      return { ...base, state: "rebalancing", line: `Selling ${sold} for ${to.join(", ")}`, tickers: [r.ticker, ...to],
        steps: [{ label: "Selling what is over target", detail: `${sold}, checked against the Chainlink price first`, state: "doing", link }] };
    }
    return { ...base, state: "unchanged", line: r.reason ?? "Nothing was sold.", note: "Nothing was sold.", steps: [{ label: "Not rebalanced", detail: r.reason ?? undefined, state: "skipped" }] };
  });
  // Sales the wallet asked for (through NestSeller), in the same list.
  type Sale = { hash: string; ticker: string; units: number; min_usdc: number; status: string; reason: string | null; proceeds: number | null; tx_hash: string | null; created_at: number };
  const sales = (db.prepare("SELECT hash, ticker, units, min_usdc, status, reason, proceeds, tx_hash, created_at FROM sales WHERE account = ? ORDER BY created_at DESC LIMIT 30").all(address) as Sale[]).map((r) => {
    const sold = `${(r.units / 1e8).toFixed(5)} ${r.ticker}c`, base = { id: `sale:${r.hash}`, at: r.created_at, tickers: [r.ticker] };
    const signed = { label: "Order signed in your wallet", detail: `${sold}, for at least ${usd(r.min_usdc)}`, state: "done" };
    const link = r.tx_hash ? `${BASESCAN}/tx/${r.tx_hash}` : undefined;
    if (r.status === "done")
      return { ...base, state: "sold", line: `Sold ${sold}`, amount: r.proceeds ?? r.min_usdc, rest: `from ${r.ticker}`,
        steps: [signed, { label: "Sold on Aerodrome", detail: `${sold} for ${usd(r.proceeds ?? r.min_usdc)}, checked against the Chainlink price`, state: "done", link }, { label: "USDC in your wallet", state: "done" }] };
    if (r.status === "pending" || r.status === "sent")
      return { ...base, state: "selling", line: `Selling ${sold}`, steps: [signed, { label: "Selling on Aerodrome", detail: "Nest sends it and pays the network fee", state: "doing", link }] };
    return { ...base, state: "unsold", line: r.reason ?? "Nothing was sold.", note: "Nothing was sold.", steps: [signed, { label: "Not sold", detail: r.reason ?? undefined, state: "skipped" }] };
  });
  // Buys an approved agent made from its seat (operator.ts agentBuys), one row per transaction. The app seats only Bankr.
  type AgentBuy = { tx_hash: string; stock: string; usdc_in: number; stock_out: number; at: number };
  const byTx = new Map<string, AgentBuy[]>();
  for (const b of db.prepare("SELECT tx_hash, stock, usdc_in, stock_out, at FROM agent_buys WHERE account = ? ORDER BY block_number DESC, log_index LIMIT 60").all(address) as AgentBuy[])
    byTx.set(b.tx_hash, [...(byTx.get(b.tx_hash) ?? []), b]);
  const agentBuys = [...byTx.values()].slice(0, 30).map((legs) => {
    const spent = legs.reduce((n, l) => n + l.usdc_in, 0), tickers = legs.map((l) => tickerOf(l.stock)), n = legs.length;
    return { id: `agent:${legs[0].tx_hash}`, at: legs[0].at, state: "invested", agent: "bankr",
      parts: { received: 0, from: "Bankr", legs: legs.map((l) => ({ ticker: tickerOf(l.stock), usd: l.usdc_in / 1e6, units: l.stock_out / 1e8 })) }, line: `Bankr invested ${usd(spent)} into ${n} stock${n === 1 ? "" : "s"}`,
      amount: spent, rest: `into ${n} stock${n === 1 ? "" : "s"}`, tickers,
      steps: [{ label: "Bought by Bankr from its seat", detail: `${legs.map((l) => `${(l.stock_out / 1e8).toFixed(5)} ${tickerOf(l.stock)}c`).join(", ")}, with ${usd(spent)} of your USDC`, state: "done", link: `${BASESCAN}/tx/${legs[0].tx_hash}` },
        { label: "Stock in your wallet", state: "done" }] };
  });
  const activity = [...payments, ...moves, ...sales, ...agentBuys].sort((a, b) => b.at - a.at);

  // Selling to rebalance, as the Mix sheet shows it: null until the rebalancer is deployed.
  const limits = db.prepare("SELECT ticker, permission, revoked_at, signature FROM sell_limits WHERE account = ? AND revoke_tx IS NULL ORDER BY created_at").all(address) as { ticker: string; permission: string; revoked_at: number | null; signature: string | null }[];
  const asked = Number((db.prepare("SELECT value FROM state WHERE key = ?").get(`rebalance_now:${address}`) as { value: string } | undefined)?.value ?? 0);
  const selling = REBALANCER ? {
    // Signed and live: an unsigned reservation is not a limit yet.
    limits: limits.filter((l) => !l.revoked_at && l.signature).map((l) => { const p = JSON.parse(l.permission); return { ticker: l.ticker, units: Number(p.allowance) / 1e8, end: Number(p.end) * 1000 }; }),
    cancelling: limits.some((l) => l.revoked_at),
    asked: asked > 0,
  } : null;

  // Telegram: offered once the bot process has started (it records its name); linked when a chat follows this account.
  const bot = (db.prepare("SELECT value FROM state WHERE key = 'telegram_bot'").get() as { value: string } | undefined)?.value;
  const telegram = bot ? { bot, linked: !!db.prepare("SELECT 1 FROM telegram_chats WHERE account = ?").get(address) } : null;

  // Holdings straight from chain: each pickable stock's balance, valued at its pool price.
  // What each holding cost, from Nest's own record at the average price paid: every buy (Nest's, Bankr's from its seat,
  // a rebalance's) adds its USDC and units, and a sale or a rebalance takes out its share of the cost, in the order Base
  // mined them (a queued sale counts when it went through, not when it was asked for).
  const ledger: Parameters<typeof averageCost>[0] = []; // units below zero: sold
  const buys = (raw: string | null, at: number) => (raw ? (JSON.parse(raw) as Delivered) : []).forEach((d) => ledger.push({ at, ticker: tickerOf(d.stock), usd: Number(d.usdcIn) / 1e6, units: Number(d.stockOut) / 1e8 }));
  for (const r of db.prepare("SELECT delivered, COALESCE(mined_at, updated_at) AS at FROM investments WHERE account = ? AND status = 'confirmed'").all(address) as { delivered: string | null; at: number }[]) buys(r.delivered, r.at);
  for (const b of db.prepare("SELECT stock, usdc_in, stock_out, at FROM agent_buys WHERE account = ?").all(address) as AgentBuy[]) ledger.push({ at: b.at, ticker: tickerOf(b.stock), usd: b.usdc_in / 1e6, units: b.stock_out / 1e8 });
  for (const r of db.prepare("SELECT ticker, units, updated_at AS at FROM sales WHERE account = ? AND status = 'done'").all(address) as { ticker: string; units: number; at: number }[]) ledger.push({ at: r.at, ticker: r.ticker, usd: 0, units: -r.units / 1e8 });
  for (const r of db.prepare("SELECT ticker, units, delivered, COALESCE(mined_at, updated_at) AS at FROM rebalances WHERE account = ? AND status = 'done'").all(address) as { ticker: string; units: number; delivered: string | null; at: number }[]) {
    ledger.push({ at: r.at, ticker: r.ticker, usd: 0, units: -r.units / 1e8 });
    buys(r.delivered, r.at);
  }
  const book = averageCost(ledger);
  // Any read Base does not answer fails the whole request, so the app keeps its last good view instead of showing zeros.
  const holdings = (await holdingsOf(address as Hex, PICKABLE)).map((h) => {
    // Holding at least what Nest bought: those units and what they cost (extra tokens, a gift or an outside buy, have no
    // known cost). Holding less: some left the wallet outside Nest's record, and which ones is unknown, so no cost.
    const p = book[h.ticker], bought = p && p.units > 0 && h.units >= p.units * 0.999 ? p.units : 0;
    return { ...h, ...(bought > 0 && { paid: (p.usd * bought) / p.units, bought }) };
  });

  const usdc = Number(await publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address as Hex] })) / 1e6;
  // The limit means at most this much in any seven days. Base's own count for this permission's period is the other bound; the larger is shown.
  let week: { spent: number; cap: number } | null = null;
  if (rule && perm) {
    const p = JSON.parse(perm.permission);
    const period = perm.approved_tx && Date.now() / 1000 < Number(p.end) // a permission that has run out has no current period to read
      ? await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "getCurrentPeriod", args: [{ ...p, allowance: BigInt(p.allowance), salt: BigInt(p.salt) }] })
      : null;
    const chainNow = Number((await publicClient.getBlock()).timestamp) * 1000;
    week = { spent: Math.max(period ? Number(period.spend) : 0, weekSpend(address, chainNow)) / 1e6, cap: rule.weekly_cap / 1e6 };
  }

  const monthStart = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  const period = (name: string, since: number) => {
    const landed = (db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM deposits WHERE account = ? AND at >= ?").get(address, since) as { n: number }).n;
    const invested = (db.prepare("SELECT COALESCE(SUM(usdc_in), 0) AS n FROM investments WHERE account = ? AND status = 'confirmed' AND created_at >= ?").get(address, since) as { n: number }).n;
    return { name, landed: landed / 1e6, kept: (landed - invested) / 1e6, invested: invested / 1e6, held: holdings.length };
  };

  const body = {
    rule: rule ? { keep: rule.keep_bps / 100, picked: JSON.parse(rule.stocks), weights: rule.weights ? JSON.parse(rule.weights) : undefined, limit: rule.weekly_cap / 1e6, settled: !!rule.settled } : null,
    permission: perm ? { hash: perm.hash, approved: !!perm.approved_tx, signed: { signature: perm.signature, permission: JSON.parse(perm.permission) } } : null,
    payments: activity,
    holdings,
    selling,
    telegram,
    usdc,
    week,
    canJoin: mayJoin(address),
    payName: (db.prepare("SELECT name FROM names WHERE account = ?").get(address) as { name: string } | undefined)?.name ?? "", // on its public pay link
    periods: { month: period("This month", monthStart), all: period("All time", 0) },
  };
  accountCache.set(address, { at: Date.now(), body });
  return NextResponse.json(body);
}
