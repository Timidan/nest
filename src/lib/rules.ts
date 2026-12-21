import { POOLS } from "./pools.ts";
import { STOCKS } from "./stocks.ts";

// How one incoming payment is split by the user's rule. Amounts are USDC base units (6 decimals).
// $0.01: tiny payments still buy. The operator pays the gas (about a cent a buy on Base), not the user, and price impact
// at this size is nil; below a cent a leg is kept as USDC.
export const MIN_LEG = 10_000;
// The weekly limit the user signs, in whole dollars. No ceiling: the user chooses, and every buy is also held to
// what the wallet holds at that moment (see `balance` in planInvestment).
export const LIMIT_MIN = 1;
export const LIMITS = [20, 50, 100]; // the weekly limits offered, in dollars (the landing's sample uses the same)
export const MIN_DEPTH_USD = 50_000; // stocks whose USDC pool is shallower than this are not offered
// The router holds every buy to the stock's Chainlink price, so only stocks with a feed can be bought.
export const PICKABLE = STOCKS.filter((s) => s.navFeed && (POOLS[s.ticker]?.depthUsd ?? 0) >= MIN_DEPTH_USD).map((s) => s.ticker);

export type Rule = { keepBps: number; stocks: string[]; weights?: Record<string, number>; weeklyCap: number };
export type Leg = { ticker: string; usdcIn: number };
export type Plan = { kept: number; legs: Leg[]; skipped?: string };

// Relative weights between the picked stocks (1 to 10 each); a stock without one counts as 5, so no weights means equal.
export const WEIGHT_MIN = 1, WEIGHT_MAX = 10, WEIGHT_DEFAULT = 5;
export const weightOf = (rule: Pick<Rule, "weights">, t: string) => rule.weights?.[t] ?? WEIGHT_DEFAULT;

const usd = (n: number) => `$${(n / 1e6).toFixed(2)}`;

/**
 * The invested share is capped by what is left of this week's limit. It goes to the stocks furthest below their
 * target weight once this payment is counted (`held` is each pick's current value in USDC base units), so the mix
 * moves back toward its targets with new money and nothing is ever sold. No buy is under MIN_LEG ($0.01): a small payment buys
 * fewer stocks, and ties go to whose turn it is (rotation). Rounding dust stays as USDC with the kept share.
 * `balance` is the USDC the wallet holds right now and is free to spend: a buy never plans for more than that.
 */
export function planInvestment(amount: number, rule: Rule, spentThisWeek: number, rotation = 0, held: Record<string, number> = {}, balance = Infinity): Plan {
  const keepAll = (skipped: string): Plan => ({ kept: amount, legs: [], skipped });
  const wanted = Math.floor((amount * (10_000 - rule.keepBps)) / 10_000);
  const room = Math.max(0, rule.weeklyCap - spentThisWeek);
  const invest = Math.min(wanted, room, Math.max(0, balance));
  const stocks = rule.stocks.filter((t) => PICKABLE.includes(t));
  if (wanted === 0) return keepAll("Your rule keeps all of it.");
  if (!stocks.length) return keepAll("None of your stocks can be bought right now. Kept as USDC.");
  if (room === 0) return keepAll(`You reached your limit of ${usd(rule.weeklyCap)} in 7 days. Kept as USDC.`);
  if (balance < MIN_LEG && balance < Math.min(wanted, room)) return keepAll("Your wallet no longer holds this money, so nothing was invested.");
  if (invest < MIN_LEG) return keepAll(`${usd(invest)} is below the ${usd(MIN_LEG)} minimum. Kept as USDC.`);
  const total = stocks.reduce((s, t) => s + weightOf(rule, t), 0);
  const after = stocks.reduce((s, t) => s + (held[t] ?? 0), 0) + invest;
  // The gaps add up to at least `invest`, so at least one is positive.
  const order = stocks
    .map((t, i) => ({ t, gap: Math.max(0, (after * weightOf(rule, t)) / total - (held[t] ?? 0)), turn: (i - (rotation % stocks.length) + stocks.length) % stocks.length }))
    .filter((o) => o.gap > 0)
    .sort((a, b) => b.gap - a.gap || a.turn - b.turn)
    .slice(0, Math.floor(invest / MIN_LEG));
  const amounts = () => { const sum = order.reduce((s, o) => s + o.gap, 0); return order.map((o) => Math.floor((invest * o.gap) / sum)); };
  let each = amounts();
  while (order.length > 1 && each[each.length - 1] < MIN_LEG) { order.pop(); each = amounts(); } // fold the smallest into the rest
  const legs = order.map((o, i) => ({ ticker: o.t, usdcIn: each[i] }));
  return { kept: amount - legs.reduce((s, l) => s + l.usdcIn, 0), legs };
}

/** Each stock's cost at the average price paid: a buy adds its USDC and units, a sale (units below zero) takes out its
 * share of the cost. Events are folded in time order. */
export function averageCost(events: { at: number; ticker: string; usd: number; units: number }[]) {
  const book: Record<string, { usd: number; units: number }> = {};
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const p = (book[e.ticker] ??= { usd: 0, units: 0 });
    if (e.units >= 0) { p.usd += e.usd; p.units += e.units; continue; }
    p.usd -= p.units > 0 ? p.usd * Math.min(1, -e.units / p.units) : 0;
    p.units = Math.max(0, p.units + e.units);
  }
  return book;
}
