import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { accountCache, getDb, MAX_TRIES } from "@/lib/db";
import { memoFor } from "@/lib/chain";

// Puts a buy that did not go through back in the operator's queue, as it was planned, under the rule that is on now.
// No signature: a retry can only buy what the user's own signed rule allows, and the router invests a payment once.
// The attempts cap bounds the gas anyone can make the operator spend on it (three automatic tries, three by hand).
export const dynamic = "force-dynamic";


export async function POST(req: Request) {
  const { account, id } = (await req.json().catch(() => ({}))) as { account?: string; id?: string };
  const [tx, log] = (id ?? "").split(":");
  if (!account || !isAddress(account) || !/^0x[0-9a-f]{64}$/i.test(tx ?? "") || !/^\d+$/.test(log ?? "")) return NextResponse.json({ error: "That payment is not known." }, { status: 400 });
  const db = getDb();
  const live = db.prepare("SELECT hash FROM permissions WHERE account = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1").get(account.toLowerCase()) as { hash: string } | undefined;
  if (!live) return NextResponse.json({ error: "Turn your rule on first." }, { status: 409 });
  const r = db.prepare(`UPDATE investments SET status = 'pending', tx_hash = NULL, raw_tx = NULL, nonce = NULL, reason = NULL, attempts = MAX(attempts, 2) + 1, updated_at = ?
    WHERE memo = ? AND account = ? AND status = 'failed' AND attempts < ?`).run(Date.now(), memoFor(tx as `0x${string}`, Number(log)), account.toLowerCase(), MAX_TRIES);
  if (!r.changes) return NextResponse.json({ error: "This payment cannot be tried again." }, { status: 409 });
  accountCache.delete(account.toLowerCase());
  return NextResponse.json({ ok: true });
}
