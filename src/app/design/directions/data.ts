import type { ReactNode } from "react";
import { POOLS } from "@/lib/pools";
import { PICKABLE } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";

// One sample account for the three design directions (development only). The figures are examples sized like real pay,
// and they include the awkward rows on purpose: a payment still being invested and cut by the weekly limit, one kept in
// full, an agent's buy, a rebalance, a sale, a send, and a holding with no recorded cost under the longest company name.
export const SAMPLE = "0x2094e607a6df914b6c536a3c50d9cf79ac71bf6c";
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const usd = (n: number, digits = 2) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
export const signed = (n: number) => `${n < 0 ? "−" : "+"}${usd(Math.abs(n))}`;
export const pct = (n: number, digits = 1) => `${n.toFixed(digits)}%`;
export const signedPct = (n: number, digits = 1) => `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(digits)}%`;
export const units = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

// Prices are the ones the live site showed on 19 Dec 2026. The day's change is an example. Pool depth is real (src/lib/pools.ts).
const QUOTES: Record<string, [price: number, day: number, short: string]> = {
  NVDA: [141.56, 1.2, "NVIDIA"], GOOGL: [284.41, -0.4, "Alphabet"], AMZN: [265.95, 0.7, "Amazon"], META: [713.75, -1.1, "Meta"],
  SPCX: [154.55, 2.6, "SpaceX"], ANT: [153.44, 3.8, "Anthropic"], SNDK: [734.66, 3.1, "Sandisk"], MSTR: [59.85, -2.3, "Strategy"],
  AAPL: [338.39, 0.2, "Apple"], TSLA: [392.78, -0.9, "Tesla"], MSFT: [454.61, 0.5, "Microsoft"],
};
export type Stock = { t: string; name: string; full: string; price: number; day: number; depth: number };
export const MARKET: Stock[] = PICKABLE.filter((t) => QUOTES[t]).map((t) => ({
  t, name: QUOTES[t][2], full: STOCKS.find((s) => s.ticker === t)!.name, price: QUOTES[t][0], day: QUOTES[t][1], depth: POOLS[t].depthUsd,
}));
export const stock = (t: string) => MARKET.find((s) => s.t === t)!;
/** A stock's full name, or the ticker when the sample market does not list it. */
export const fullOf = (t: string) => MARKET.find((s) => s.t === t)?.full ?? t;

// The rule. A pick's weight is 1 to 10, as in the live product; its share is its weight over the sum.
export const RULE = { keep: 80, weights: { NVDA: 7, ANT: 6, MSFT: 4, GOOGL: 3 } as Record<string, number>, limit: 500, used: 300, until: "19 Mar 2027" };
export const shares = (weights: Record<string, number>) => {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(weights).map(([t, w]) => ({ t, share: (w / sum) * 100 }));
};

export type Leg = { t: string; usd: number; units: number };
/** One payment through the rule: what is kept, what is invested (never more than the weekly limit has left) and each buy. */
export function split(pay: number, keep: number, weights: Record<string, number>, left: number) {
  const want = Math.max(0, (pay * (100 - keep)) / 100);
  const invest = Math.min(want, Math.max(0, left));
  const parts = shares(weights);
  const legs: Leg[] = parts.map(({ t, share }) => ({ t, usd: Math.floor(invest * share + 1e-6) / 100, units: (invest * share) / 100 / stock(t).price }));
  const drift = Math.round((invest - legs.reduce((a, l) => a + l.usd, 0)) * 100) / 100; // cents lost to rounding go to the first buy
  if (legs[0] && drift) legs[0] = { ...legs[0], usd: Math.round((legs[0].usd + drift) * 100) / 100 };
  return { want, invest, kept: pay - invest, capped: want > invest + 0.004, legs };
}

export type Holding = { t: string; units: number; cost?: number };
export const HOLDINGS: Holding[] = [
  { t: "NVDA", units: 9.2, cost: 1150 },
  { t: "ANT", units: 7, cost: 880 },
  { t: "MSFT", units: 2, cost: 940 },
  { t: "GOOGL", units: 2, cost: 520 },
  { t: "SPCX", units: 1.5 }, // sent in from another wallet: no cost recorded, and not in the rule
];
export const worth = (h: Holding) => h.units * stock(h.t).price;
export const CASH = 3840;
export const IN_STOCKS = HOLDINGS.reduce((a, h) => a + worth(h), 0);
export const TOTAL = CASH + IN_STOCKS;
const priced = HOLDINGS.filter((h) => h.cost);
export const COST = priced.reduce((a, h) => a + h.cost!, 0);
export const GAIN = priced.reduce((a, h) => a + worth(h), 0) - COST;
/** Each rule stock's share of the rule's holdings today, beside its target. */
export const mix = () => {
  const inRule = HOLDINGS.filter((h) => RULE.weights[h.t]);
  const sum = inRule.reduce((a, h) => a + worth(h), 0);
  const target = Object.fromEntries(shares(RULE.weights).map((s) => [s.t, s.share]));
  return inRule.map((h) => ({ t: h.t, actual: (worth(h) / sum) * 100, target: target[h.t] }));
};

export type Row = {
  id: string; date: string; time: string; when?: string; line?: string; // `line`: what the list says after the state word, when the row has no buys to count
  // `when` is the full date and time for the details, when the short date is not enough
  kind: "payment" | "deposit" | "agent" | "rebalance" | "sale" | "sent";
  title: string; via?: string; cash: number; // what the event itself moved in or out of USDC, before any buys
  state: "Investing" | "Invested" | "Kept" | "Bought" | "Rebalanced" | "Sold" | "Sent";
  buys: Leg[]; sold?: Leg; note?: string; took?: string; premium?: number; cashAfter: number;
  // Real payments only; the sample sets none of these.
  link?: string; // the transaction on Basescan
  steps?: { label: string; detail?: ReactNode; state: "done" | "doing" | "skipped"; link?: string }[]; // replaces the steps composed from `buys`
  retry?: () => void; // shows "Try again" in the details
};
const buys = (pay: number, left = Infinity) => split(pay, RULE.keep, RULE.weights, left).legs;
const leg = (t: string, dollars: number): Leg => ({ t, usd: dollars, units: dollars / stock(t).price });
/** Newest first. cashAfter is the USDC balance once the row and its buys are done. */
export const ROWS: Row[] = [
  { id: "r9", date: "19 Dec", time: "09:41", kind: "payment", title: "Kora Studio", via: "Pay link", cash: 1500, state: "Investing", buys: buys(1500, 200), note: "This week's limit has $200 left, so $200 of this payment's $300 share is invested.", cashAfter: 3640 },
  { id: "r8", date: "16 Dec", time: "14:02", kind: "payment", title: "Halden & Voss", via: "Pay link", cash: 1500, state: "Invested", buys: buys(1500), took: "1 min 12 s", premium: 0.21, cashAfter: 2340 },
  { id: "r7", date: "14 Dec", time: "18:30", kind: "agent", title: "Bankr bought Anthropic", via: "Agent", cash: 0, state: "Bought", buys: [leg("ANT", 50)], took: "9 s", premium: 0.34, cashAfter: 1140 },
  { id: "r6", date: "13 Dec", time: "08:00", kind: "rebalance", title: "Rebalanced", via: "Weekly", cash: 0.21, state: "Rebalanced", sold: leg("MSFT", 42.1), buys: [leg("NVDA", 25.2), leg("ANT", 16.69)], premium: 0.18, cashAfter: 1190 },
  { id: "r5", date: "11 Dec", time: "11:15", kind: "sale", title: "Sold Alphabet", cash: 56.61, state: "Sold", sold: leg("GOOGL", 56.61), buys: [], premium: 0.12, cashAfter: 1189.79 },
  { id: "r4", date: "9 Dec", time: "16:20", kind: "payment", title: "Tobi Adeyemi", via: "Transfer", cash: 40, state: "Kept", buys: [], note: "The pool price was more than 3% above the Chainlink price, so nothing was bought.", cashAfter: 1133.18 },
  { id: "r3", date: "5 Dec", time: "10:05", kind: "sent", title: "Sent to 0x7c3a…91e2", cash: -400, state: "Sent", buys: [], cashAfter: 1093.18 },
  { id: "r2", date: "2 Dec", time: "14:00", kind: "payment", title: "Halden & Voss", via: "Pay link", cash: 1500, state: "Invested", buys: buys(1500), took: "58 s", premium: 0.09, cashAfter: 1493.18 },
  { id: "r1", date: "28 Nov", time: "12:44", kind: "deposit", title: "Added from your wallet", via: "Transfer", cash: 250, state: "Invested", buys: buys(250), took: "1 min 4 s", premium: 0.15, cashAfter: 293.18 },
];
export const bought = (r: Row) => r.buys.reduce((a, l) => a + l.usd, 0);

/** Total value over the last 90 days: a fixed wobble around a rising line, with a step up at each payment in ROWS. */
export const SERIES: number[] = (() => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5);
  const steps: Record<number, number> = { 68: 250, 72: 1500, 75: -400, 79: 40, 86: 1500, 89: 1500 };
  const out: number[] = [];
  let v = 3210;
  for (let i = 0; i < 90; i++) { v = v * (1 + 0.0009 + rand() * 0.03) + (steps[i] ?? 0); out.push(v); }
  const k = TOTAL / out[out.length - 1];
  return out.map((x, i) => x * (1 + (k - 1) * (i / (out.length - 1)))); // ends exactly on today's total
})();
