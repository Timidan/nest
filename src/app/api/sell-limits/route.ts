import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { decodeFunctionResult, encodeFunctionData, erc20Abi, isAddress, parseEther, type Hex } from "viem";
import { isTeam, mixData, publicClient, REBALANCER, sellingMessage, SPM, spmAbi } from "@/lib/chain";
import { accountCache, activateSellLimit, getDb, reserveSellLimits, sellingGen, stopSelling } from "@/lib/db";
import { WEIGHT_DEFAULT } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";

// Sell limits: a stock spend permission per stock that lets NestRebalancer sell some of it, only to buy the user's own
// mix. Two steps. Reserve: Nest builds the exact permissions (a quarter of each picked stock the wallet holds, a week,
// 90 days, the rule's mix) and records them before the wallet signs, so any signature it may meet is one it can
// cancel on chain. Activate: the signed permission is matched to its reservation. One mix at a time (db.ts).
export const dynamic = "force-dynamic";
const WEEK = 7 * 24 * 3600, LIFETIME = 90 * 86_400;
const SAVES_A_DAY = 24; // new limits per account a day (two full baskets): each costs the operator an approval and, later, a revoke
const FEE_RESERVE = parseEther("0.00002"); // as in /api/permission: held back per permission the operator still owes a revoke
const OPERATOR = process.env.OPERATOR_ADDRESS;

type Permission = { account: Hex; spender: Hex; token: Hex; allowance: string; period: number; start: number; end: number; salt: string; extraData: Hex };
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const struct = (p: Permission) => ({ ...p, allowance: BigInt(p.allowance), salt: BigInt(p.salt) });
const hashOf = (p: Permission) => publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "getHash", args: [struct(p)] });

/** The live rule's picks and the mix a sell limit must carry, or null without a live rule. */
function liveMix(account: string) {
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM permissions WHERE account = ? AND revoked_at IS NULL").get(account)) return null;
  const rule = db.prepare("SELECT stocks, weights FROM rules WHERE account = ?").get(account) as { stocks: string; weights: string | null } | undefined;
  if (!rule) return null;
  const picked = JSON.parse(rule.stocks) as string[], weights = JSON.parse(rule.weights ?? "{}") as Record<string, number>;
  return { picked, mix: mixData(picked, picked.map((t) => weights[t] ?? WEIGHT_DEFAULT)).toLowerCase() };
}

export async function POST(req: Request) {
  if (!REBALANCER) return fail("Selling to rebalance starts when Nest's rebalancer is deployed.", 503);
  const body = (await req.json().catch(() => ({}))) as { account?: string; reserve?: boolean; permission?: { signature?: Hex; permission?: Permission } };
  return body.reserve ? reserve(body.account) : activate(body.permission);
}

/** Step 1: the permissions to sign. No wallet signature needed: only for an account with a live rule, at most one per stock until a stop. */
async function reserve(given?: string) {
  const account = given?.toLowerCase();
  if (!account || !isAddress(account)) return fail("Missing account.");
  const live = liveMix(account);
  if (!live) return fail("Turn your rule on first.", 409);
  const gen = sellingGen(account); // before any read: a stop while this runs wins
  const db = getDb();
  // Charged only for what would be new: a stock already reserved or allowed costs nothing more.
  const have = new Set((db.prepare("SELECT ticker FROM sell_limits WHERE account = ? AND revoked_at IS NULL").all(account) as { ticker: string }[]).map((r) => r.ticker));
  const fresh = live.picked.filter((t) => !have.has(t)).length;
  if (fresh && OPERATOR && isAddress(OPERATOR) && !isTeam(account)) {
    const owed = (db.prepare("SELECT (SELECT COUNT(*) FROM permissions WHERE revoke_tx IS NULL) + (SELECT COUNT(*) FROM sell_limits WHERE revoke_tx IS NULL) AS n").get() as { n: number }).n;
    if ((await publicClient.getBalance({ address: OPERATOR })) < BigInt(owed + fresh) * FEE_RESERVE) return fail("Nest is at capacity right now. Try again later.", 503);
  }
  const now = Math.floor(Date.now() / 1000);
  const held = await Promise.all(live.picked.map(async (ticker) => {
    const token = STOCKS.find((s) => s.ticker === ticker)!.token;
    return { ticker, token, allowance: (await publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account as Hex] })) / 4n };
  }));
  const candidates = await Promise.all(held.filter((h) => h.allowance > 0n).map(async (h) => { // a dust holding gets no limit
    const permission: Permission = { account: account as Hex, spender: REBALANCER!, token: h.token, allowance: String(h.allowance), period: WEEK, start: now, end: now + LIFETIME, salt: `0x${randomBytes(32).toString("hex")}`, extraData: live.mix as Hex };
    return { ticker: h.ticker, hash: await hashOf(permission), permission };
  }));
  if (!candidates.length) return fail("Nest sells only stocks of your rule that you hold.", 409);
  const r = reserveSellLimits(account, gen, live.mix, candidates, isTeam(account) ? 1_000 : SAVES_A_DAY);
  if ("error" in r) return fail(r.error, 409);
  if (!r.grants.length) return fail("Nest can already sell every stock of your rule that you hold.", 409);
  return NextResponse.json({ grants: r.grants });
}

/** Step 2: a permission the wallet signed. Matched to its reservation; one Nest never reserved is cancelled on chain. */
async function activate(signed?: { signature?: Hex; permission?: Permission }) {
  const p = signed?.permission;
  if (!p || !signed?.signature || !isAddress(p.account) || !isAddress(p.spender) || !isAddress(p.token)) return fail("Missing the signed sell limit.");
  if (p.spender.toLowerCase() !== REBALANCER!.toLowerCase()) return fail("This limit was signed for a different version of Nest. Reload the page and sign it again.");
  const account = p.account.toLowerCase();
  let hash: Hex;
  try {
    hash = await hashOf(p);
    // Coinbase's own check of the signature: it reverts on a bad one and returns false for a permission already revoked.
    const { data } = await publicClient.call({ to: SPM, data: encodeFunctionData({ abi: spmAbi, functionName: "approveWithSignature", args: [struct(p), signed.signature] }) });
    if (!data || !decodeFunctionResult({ abi: spmAbi, functionName: "approveWithSignature", data })) throw new Error();
  } catch {
    return fail("The wallet signature did not check out. Try again.");
  }
  const ticker = STOCKS.find((s) => s.token.toLowerCase() === p.token.toLowerCase())?.ticker ?? p.token.toLowerCase();
  const why = activateSellLimit(account, hash, ticker, p, signed.signature, liveMix(account)?.mix ?? null, isTeam(account) ? 1_000 : SAVES_A_DAY);
  accountCache.delete(account);
  return why ? fail(why, 409) : NextResponse.json({ ok: true, hash });
}

/** A signed request from the wallet: stop selling, or rebalance now. Signing is free; the signature proves the account asked. */
async function signedBy(req: Request, what: "Stop selling" | "Rebalance now") {
  const b = (await req.json().catch(() => ({}))) as { account?: string; signedAt?: string; signature?: Hex };
  const account = b.account?.toLowerCase();
  if (!account || !isAddress(account)) return { error: fail("Missing account.") };
  const age = Date.now() - Date.parse(b.signedAt ?? "");
  if (!b.signature || !(age > -60_000 && age < 10 * 60_000)) return { error: fail("Sign the request in your wallet.", 401) };
  const ok = await publicClient.verifyMessage({ address: account, message: sellingMessage(what, account, b.signedAt!), signature: b.signature }).catch(() => false);
  return ok ? { account } : { error: fail("The wallet signature did not check out. Try again.", 401) };
}

/** Stop selling: every live limit stops being used now, unsent rebalances close, and the operator cancels the limits on chain. */
export async function DELETE(req: Request) {
  const r = await signedBy(req, "Stop selling");
  if ("error" in r) return r.error;
  stopSelling(r.account, "You stopped selling before this rebalance went out.");
  accountCache.delete(r.account);
  return NextResponse.json({ ok: true });
}

/** Rebalance now: the operator plans one on its next pass instead of waiting for the week, within the same limits. */
export async function PUT(req: Request) {
  const r = await signedBy(req, "Rebalance now");
  if ("error" in r) return r.error;
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM sell_limits WHERE account = ? AND revoked_at IS NULL AND signature IS NOT NULL").get(r.account)) return fail("Allow Nest to sell first.", 409);
  db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`rebalance_now:${r.account}`, String(Date.now()));
  accountCache.delete(r.account);
  return NextResponse.json({ ok: true });
}
