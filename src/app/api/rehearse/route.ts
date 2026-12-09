import { NextResponse } from "next/server";
import { isAddress, type Hex } from "viem";
import { holdingsOf } from "@/lib/holdings";
import { rehearsePayment } from "@/lib/rehearse";
import { PICKABLE, WEIGHT_MAX, WEIGHT_MIN } from "@/lib/rules";

// A rule tried on Base's live state before anyone signs anything: what one payment would buy right now.
// It reads the chain and returns numbers. Nothing is sent, and nothing is saved or counted on /proof.
export const dynamic = "force-dynamic";

type Body = { amount?: number; keep?: number; picked?: string[]; weights?: Record<string, number>; limit?: number; account?: string; spent?: number };
const MAX_AMOUNT = 1_000; // dollars; a rehearsal is a preview, not a quote for size
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

// ponytail: one process, so the cache and the cap live in memory. The cap protects the RPC the operator shares;
// move both to the edge if traffic ever needs more than one instance.
const cache = new Map<string, { at: number; body: unknown }>();
const CACHE_MS = 15_000, PER_MINUTE = 40;
let minute = 0, used = 0;

export async function POST(req: Request) {
  let text = "", bytes = 0;
  const reader = req.body?.getReader(), decoder = new TextDecoder();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    bytes += part.value.byteLength;
    if (bytes > 2_000) { await reader!.cancel(); return fail("That request is too large.", 413); } // stop reading before decoding or keeping any more
    text += decoder.decode(part.value, { stream: true });
  }
  let b: Body = {};
  try { b = JSON.parse(text) as Body; } catch { return fail("Send the rule as JSON."); }
  if (!b || typeof b !== "object" || !Array.isArray(b.picked) || b.picked.some((t) => typeof t !== "string")) return fail("Pick stocks Nest can buy.");
  if (b.weights !== undefined && (b.weights === null || typeof b.weights !== "object")) return fail("Weights go from 1 to 10.");
  const picked = [...new Set(b.picked)];
  if (!(typeof b.amount === "number" && b.amount >= 1 && b.amount <= MAX_AMOUNT)) return fail(`Try a payment from $1 to $${MAX_AMOUNT}.`);
  if (!(typeof b.keep === "number" && b.keep >= 0 && b.keep <= 100)) return fail("Keep between 0% and 100%.");
  if (!picked.length || picked.some((t) => !PICKABLE.includes(t))) return fail("Pick stocks Nest can buy.");
  if (b.weights && picked.some((t) => b.weights![t] !== undefined && !(Number.isInteger(b.weights![t]) && b.weights![t] >= WEIGHT_MIN && b.weights![t] <= WEIGHT_MAX))) return fail("Weights go from 1 to 10.");
  if (!(typeof b.limit === "number" && Number.isSafeInteger(b.limit * 1_000_000) && b.limit >= 1)) return fail("Set a weekly limit.");
  const account = b.account && isAddress(b.account) ? (b.account.toLowerCase() as Hex) : undefined;
  const spent = typeof b.spent === "number" && b.spent > 0 ? b.spent : 0;

  const key = JSON.stringify([b.amount, b.keep, picked, picked.map((t) => b.weights?.[t]), b.limit, account, spent]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json(hit.body);
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) { minute = now; used = 0; cache.clear(); }
  if (++used > PER_MINUTE) return fail("Base is busy with rehearsals. Try again in a minute.", 429);

  try {
    // Signed in, the rehearsal starts from what the wallet already holds, so it shows where the next payment really goes.
    const held: Record<string, number> = {};
    if (account) for (const h of await holdingsOf(account, picked)) held[h.ticker] = Math.round((h.now ?? 0) * 1e6);
    const rule = { keepBps: Math.round(b.keep * 100), stocks: picked, weights: b.weights, weeklyCap: b.limit * 1_000_000 };
    const body = await rehearsePayment(Math.round(b.amount * 1e6), rule, Math.round(spent * 1e6), held);
    cache.set(key, { at: Date.now(), body });
    return NextResponse.json(body);
  } catch {
    return fail("Unable to reach Base right now. Try again.", 502); // never canned numbers
  }
}
