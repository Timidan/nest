// Turns the real account (what /api/account returns, plus live prices) into the model the approved screens draw.
// Nothing here invents a figure: every number is the account's own, converted in shape only.
import type { LiveModel } from "./design/directions/d4";
import type { Row } from "./design/directions/data";
import { boughtNow, type Holding, type PayState, type Payment, type Prices, type RuleDraft, type Week } from "./account";
import { WEIGHT_DEFAULT } from "@/lib/rules";

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const FULL = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
/** A state is a word. These are the words the screens show for each state the server reports. */
const WORD: Record<PayState, string> = {
  investing: "Investing", invested: "Invested", kept: "Kept", landed: "Landed", failed: "Not invested",
  rebalancing: "Rebalancing", rebalanced: "Rebalanced", unchanged: "Not rebalanced", selling: "Selling", sold: "Sold", unsold: "Not sold",
};
const kindOf = (p: Payment): Row["kind"] => (p.id.startsWith("sale:") ? "sale" : p.id.startsWith("rebalance:") ? "rebalance" : p.agent ? "agent" : "payment");

export function toRow(p: Payment, retry?: (id: string) => void): Row {
  const kind = kindOf(p), when = new Date(p.at), parts = p.parts; // the server gives milliseconds
  const privately = parts?.from === "A private link";
  return {
    id: p.id, date: DAY.format(when), time: TIME.format(when), when: `${FULL.format(when)} UTC`, kind,
    title: kind === "payment" ? (parts?.from ?? "Payment") : kind === "agent" ? "Bankr invested" : kind === "rebalance" ? "Rebalance" : p.line, // the state word says how it went
    via: kind === "payment" ? (privately ? "Private link" : "Transfer") : kind === "agent" ? "Agent" : undefined,
    cash: kind === "payment" ? parts?.received ?? 0 : kind === "sale" && p.state === "sold" ? (p.amount ?? 0) / 1e6 : 0, // a rebalance moves stock to stock: no money in
    state: WORD[p.state] as Row["state"],
    buys: (parts?.legs ?? []).map((l) => ({ t: l.ticker, usd: l.usd, units: l.units })),
    line: kind === "rebalance" ? p.line : undefined,
    note: p.note ?? (kind === "payment" && (p.state === "kept" || p.state === "failed") ? p.line : undefined),
    cashAfter: 0,
    steps: p.steps, link: p.steps.find((s) => s.link)?.link,
    retry: p.retry && retry ? () => retry(p.id) : undefined,
  };
}

type Account = { payments: Payment[]; holdings: Holding[]; usdc: number; week: Week | null; rule: RuleDraft | null };
/** A saved rule as the screens show it: each pick with its weight. */
export const ruleOf = (r: RuleDraft) => ({ keep: r.keep, weights: Object.fromEntries(r.picked.map((t) => [t, r.weights?.[t] ?? WEIGHT_DEFAULT])), limit: r.limit });
export function toModel(view: Account, on: boolean, prices: Prices, rest: Pick<LiveModel, "play" | "on" | "slots" | "header" | "mix" | "foot">, retry?: (id: string) => void): LiveModel {
  const held = new Map(view.holdings.map((h) => [h.ticker, h]));
  const price = (t: string) => prices[t] ?? (held.get(t)?.units ? (held.get(t)!.now ?? 0) / held.get(t)!.units : 0);
  // Gain is said only for what Nest bought, because only that has a known cost.
  const priced = view.holdings.filter((h) => h.paid && boughtNow(h) !== undefined);
  const cost = priced.reduce((a, h) => a + h.paid!, 0), now = priced.reduce((a, h) => a + boughtNow(h)!, 0);
  const r = view.rule;
  return {
    sample: false,
    rows: view.payments.map((p) => toRow(p, retry)),
    // cost spread over the whole holding at Nest's own price, so a stock's percentage is that of the units Nest bought
    holdings: view.holdings.map((h) => ({ t: h.ticker, units: h.units, cost: h.paid && h.bought ? (h.paid * h.units) / h.bought : undefined })),
    price, cash: view.usdc,
    rule: on && r ? ruleOf(r) : null,
    used: view.week?.spent ?? 0,
    gain: cost > 0 ? { usd: now - cost, pct: ((now - cost) / cost) * 100 } : null,
    count: view.payments.length,
    ...rest,
  };
}
