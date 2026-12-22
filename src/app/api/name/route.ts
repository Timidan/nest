import { NextResponse } from "next/server";
import { isAddress, type Hex } from "viem";
import { nameMessage, publicClient } from "@/lib/chain";
import { accountCache, getDb } from "@/lib/db";
import { nameProblem, tidyName } from "@/lib/payname";

// The name on an account's public pay link. Only the account's own wallet can set it, by signing a free message that
// carries the name; an empty name takes it off. A private link never shows it.
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const b = ((await req.json().catch(() => null)) ?? {}) as { account?: unknown; name?: unknown; signedAt?: unknown; signature?: Hex };
  const account = String(b.account ?? "").toLowerCase(), name = tidyName(String(b.name ?? "")), signedAt = String(b.signedAt ?? ""), db = getDb();
  if (!isAddress(account) || !db.prepare("SELECT 1 FROM accounts WHERE address = ?").get(account)) return fail("Turn your rule on first.", 409);
  const problem = name && nameProblem(name);
  if (problem) return fail(problem);
  const age = Date.now() - Date.parse(signedAt);
  if (!b.signature || !(age > -60_000 && age < 10 * 60_000)) return fail("Sign the request in your wallet.", 401);
  const ok = await publicClient.verifyMessage({ address: account, message: nameMessage(account, name, signedAt), signature: b.signature }).catch(() => false);
  if (!ok) return fail("The wallet signature did not check out. Try again.", 401);
  if (name) db.prepare("INSERT INTO names (account, name, at) VALUES (?1, ?2, ?3) ON CONFLICT(account) DO UPDATE SET name = ?2, at = ?3").run(account, name, Date.now());
  else db.prepare("DELETE FROM names WHERE account = ?").run(account);
  accountCache.delete(account);
  return NextResponse.json({ name });
}
