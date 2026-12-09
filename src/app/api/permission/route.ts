import { NextResponse } from "next/server";
import { decodeFunctionResult, encodeFunctionData, isAddress, parseEther, type Hex } from "viem";
import { isTeam, mayJoin, mixData, offMessage, publicClient, readRuleData, ROUTER, SPM, spmAbi, USDC } from "@/lib/chain";
import { accountCache, getDb, stopSelling } from "@/lib/db";
import { LIMIT_MIN, PICKABLE, WEIGHT_MAX, WEIGHT_MIN } from "@/lib/rules";
import { STOCKS } from "@/lib/stocks";

// Saves the spend permission a user signed and the rule inside it. The rule is whatever the wallet signed, read back out.
// The signature itself is checked by rehearsing Coinbase's own approveWithSignature call; nothing is sent from here.
const WEEK = 7 * 24 * 3600;
const SAVES_A_DAY = 4; // each replaced permission costs the operator one on-chain revoke, so rule changes are bounded (our own test wallets excepted)
// Every permission Nest accepts is one its operator will later pay to approve and to cancel. This much of the operator's
// ETH is held back for each permission it still owes a transaction to; new ones are taken only while that is covered.
const FEE_RESERVE = parseEther("0.00002");
const OPERATOR = process.env.OPERATOR_ADDRESS; // the operator's public address, never its key

type Signed = { signature: Hex; permissionHash?: Hex; permission: { account: Hex; spender: Hex; token: Hex; allowance: string; period: number; start: number; end: number; salt: string; extraData: Hex } };
type Body = { permission?: Signed; notUs?: boolean };

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const struct = (p: Signed["permission"]) => ({ ...p, allowance: BigInt(p.allowance), salt: BigInt(p.salt) });

export async function POST(req: Request) {
  if (!ROUTER) return fail("Nest is not live yet.", 503);
  const body = (await req.json().catch(() => ({}))) as Body;
  // US persons may not use Nest: the user's own statement, plus the host's country header where there is one.
  if (body.notUs !== true) return fail("Confirm you are not a US person.");
  const country = req.headers.get(process.env.COUNTRY_HEADER ?? "cf-ipcountry")?.toUpperCase();
  if (country === "US") return fail("Nest is not available in the US.", 451);

  const signed = body.permission, p = signed?.permission;
  if (!p || !signed?.signature) return fail("Missing the signed permission.");
  // The rule is read out of what the wallet signed, never from anything sent beside it: the weekly limit is the
  // permission's allowance, and the picks, the split and the weights are its extraData.
  let permission: ReturnType<typeof struct>, picked: string[], weights: Record<string, number>, keepBps: number, cap: number, settled: boolean;
  try {
    if (!isAddress(p.account) || p.spender.toLowerCase() !== ROUTER.toLowerCase() || p.token.toLowerCase() !== USDC.toLowerCase()) return fail("This rule was signed for a different version of Nest. Reload the page and sign it again.");
    if (!mayJoin(p.account)) return fail("Nest is in a closed pilot. Sign-ups open soon.", 403);
    const allowance = BigInt(p.allowance);
    // Any whole-dollar amount: there is no ceiling. (Safe-integer keeps the stored base units exact.)
    if (allowance % 1_000_000n !== 0n || allowance < BigInt(LIMIT_MIN) * 1_000_000n || allowance > BigInt(Number.MAX_SAFE_INTEGER)) return fail(`Set a weekly limit of $${LIMIT_MIN} or more, in whole dollars.`);
    if (Number(p.period) !== WEEK) return fail("The limit must be weekly.");
    cap = Number(allowance);
    const rule = readRuleData(p.extraData);
    keepBps = rule.keepBps;
    settled = rule.settled;
    if (!(keepBps >= 2000 && keepBps <= 9500 && keepBps % 500 === 0)) return fail("Keep between 20% and 95%.");
    const tickers = rule.tokens.map((token) => STOCKS.find((s) => s.token.toLowerCase() === token.toLowerCase())?.ticker);
    if (!tickers.length || new Set(tickers).size !== tickers.length || tickers.some((t) => !t || !PICKABLE.includes(t))) return fail("Pick stocks Nest can buy.");
    picked = tickers as string[];
    if (rule.weights.length !== picked.length || rule.weights.some((w) => w < WEIGHT_MIN || w > WEIGHT_MAX)) return fail(`Give each picked stock a weight from ${WEIGHT_MIN} to ${WEIGHT_MAX}.`);
    weights = Object.fromEntries(picked.map((t, i) => [t, rule.weights[i]]));
    permission = struct(p);
  } catch {
    return fail("Nest could not read this rule. Reload the page and sign it again."); // a malformed body is the sender's mistake, not a server error
  }

  const hash = await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "getHash", args: [permission] });
  const db = getDb();
  if (db.prepare("SELECT 1 FROM permissions WHERE hash = ?").get(hash)) return fail("This permission is already saved. Sign again to change your rule.", 409);
  const account = p.account.toLowerCase(), now = Date.now();
  const tooMany = () => !isTeam(account) && (db.prepare("SELECT COUNT(*) AS n FROM permissions WHERE account = ? AND created_at > ?").get(account, now - 86_400_000) as { n: number }).n >= SAVES_A_DAY;
  const slowDown = () => fail("You have changed your rule several times today. Try again tomorrow.", 429);
  if (tooMany()) return slowDown(); // before any chain call is spent on it
  if (OPERATOR && isAddress(OPERATOR) && !isTeam(account)) {
    const owed = (db.prepare("SELECT (SELECT COUNT(*) FROM permissions WHERE revoke_tx IS NULL) + (SELECT COUNT(*) FROM sell_limits WHERE revoke_tx IS NULL) AS n").get() as { n: number }).n;
    if ((await publicClient.getBalance({ address: OPERATOR })) < BigInt(owed + 1) * FEE_RESERVE) return fail("Nest is at capacity right now. Try again later.", 503);
  }
  try {
    // Coinbase's own check of the signature. It reverts on a bad signature and returns false for a permission already revoked.
    const { data } = await publicClient.call({ to: SPM, data: encodeFunctionData({ abi: spmAbi, functionName: "approveWithSignature", args: [permission, signed.signature] }) });
    if (!data || !decodeFunctionResult({ abi: spmAbi, functionName: "approveWithSignature", data })) throw new Error();
  } catch {
    return fail("The wallet signature did not check out. Try again.");
  }
  const block = Number(await publicClient.getBlockNumber()); // only money that lands after this block is this rule's to invest

  db.exec("BEGIN IMMEDIATE");
  try {
    if (tooMany()) { db.exec("ROLLBACK"); return slowDown(); } // and again inside the write, where concurrent saves cannot slip past
    db.prepare(`INSERT INTO accounts (address, country, not_us_attested_at, team, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (address) DO UPDATE SET country = excluded.country, not_us_attested_at = excluded.not_us_attested_at`).run(account, country ?? null, now, isTeam(account) ? 1 : 0, now);
    db.prepare(`INSERT INTO rules (account, keep_bps, stocks, weights, weekly_cap, settled, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (account) DO UPDATE SET keep_bps = excluded.keep_bps, stocks = excluded.stocks, weights = excluded.weights, weekly_cap = excluded.weekly_cap, settled = excluded.settled, updated_at = excluded.updated_at`)
      .run(account, keepBps, JSON.stringify(picked), JSON.stringify(weights), cap, settled ? 1 : 0, now);
    // A new rule replaces the old one. The old permission stops being used now, and the operator cancels it on chain.
    db.prepare("UPDATE permissions SET revoked_at = ? WHERE account = ? AND revoked_at IS NULL AND hash != ?").run(now, account, hash);
    // Sell limits carry the mix they were signed for: a new mix stops them (the user allows selling again under it).
    stopSelling(account, "Your mix changed before this rebalance went out.", mixData(picked, picked.map((t) => weights[t])));
    // A plain insert on the unique hash: if another request saved this permission first, this one changes nothing.
    db.prepare("INSERT INTO permissions (hash, account, permission, signature, created_at, created_block) VALUES (?, ?, ?, ?, ?, ?)")
      .run(hash, account, JSON.stringify(p), signed.signature, now, block);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    if (db.prepare("SELECT 1 FROM permissions WHERE hash = ?").get(hash)) return fail("This permission is already saved. Sign again to change your rule.", 409);
    throw e;
  }
  accountCache.delete(account);
  return NextResponse.json({ ok: true, hash });
}

/**
 * Turning a rule off. The user proves the account is theirs by signing a short message in their wallet: free, no
 * transaction. Nest stops using the permission at once, and the operator then cancels it on chain through the router
 * and pays that fee. A permission Base already shows as revoked (the user revoked it themselves) needs no signature.
 */
export async function DELETE(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { account?: string; hash?: string; signedAt?: string; signature?: Hex };
  const account = b.account?.toLowerCase();
  if (!account || !isAddress(account) || !b.hash) return fail("Missing account or permission.");
  const db = getDb();
  const row = db.prepare("SELECT permission, revoked_at FROM permissions WHERE hash = ? AND account = ?").get(b.hash, account) as { permission: string; revoked_at: number | null } | undefined;
  if (!row) return fail("No such permission.", 404);
  // A buy the operator had already sent cannot be called back: say so, instead of promising nothing more will happen.
  const inFlight = () => (db.prepare("SELECT COUNT(*) AS n FROM investments WHERE account = ? AND status = 'sent'").get(account) as { n: number }).n;
  // Already off. If another rule is live now, this page is out of date: turning off the old rule must not look like
  // turning off the new one (whose sell limits would stay live).
  const replaced = () => !!db.prepare("SELECT 1 FROM permissions WHERE account = ? AND revoked_at IS NULL").get(account);
  if (row.revoked_at) return replaced() ? fail("Your rule changed since this page loaded. Reload the page and try again.", 409) : NextResponse.json({ ok: true, inFlight: inFlight() });

  let allowed = await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "isRevoked", args: [struct(JSON.parse(row.permission))] });
  if (!allowed) {
    const age = Date.now() - Date.parse(b.signedAt ?? "");
    if (!b.signature || !(age > -60_000 && age < 10 * 60_000)) return fail("Sign the turn-off request in your wallet.", 401);
    allowed = await publicClient.verifyMessage({ address: account, message: offMessage(account, b.hash, b.signedAt!), signature: b.signature }).catch(() => false);
    if (!allowed) return fail("The wallet signature did not check out. Try again.", 401);
  }
  const now = Date.now();
  let changed = false;
  db.exec("BEGIN");
  try {
    // Only if this permission is still the live one: a request that arrives after the rule was replaced touches nothing.
    changed = db.prepare("UPDATE permissions SET revoked_at = ? WHERE hash = ? AND revoked_at IS NULL").run(now, b.hash).changes > 0;
    if (changed) {
      // Its planned buys close now. The operator also refuses to send a buy whose permission is no longer live.
      db.prepare("UPDATE investments SET status = 'skipped', reason = ?, updated_at = ? WHERE account = ? AND status = 'pending' AND (permission = ? OR permission IS NULL)")
        .run("Your rule was turned off before this was invested. Kept as USDC.", now, account, b.hash);
      stopSelling(account, "Your rule was turned off before this rebalance went out."); // and selling stops with it
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  accountCache.delete(account);
  if (!changed && replaced()) return fail("Your rule changed since this page loaded. Reload the page and try again.", 409);
  return NextResponse.json({ ok: true, inFlight: inFlight() });
}
