import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { claimGift, giftState } from "@/lib/gift";
import { accountCache } from "@/lib/db";

// Gift boxes (src/lib/gift.ts). GET: a code's state, never an amount before it is opened. POST: open the next box for
// a code, into the claimer's own Nest wallet or one of their private pay links.
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const CODE = /^[2-9A-HJ-NP-Z]{8}$/;
// ponytail: one process, so the per-minute cap lives in memory, like the other routes'.
const PER_MINUTE = 20;
let minute = 0, used = 0;

export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code")?.toUpperCase() ?? "";
  if (!CODE.test(code)) return fail("That gift code is not one of ours.", 404);
  return NextResponse.json(giftState(code));
}

export async function POST(req: Request) {
  const m = Math.floor(Date.now() / 60_000);
  if (m !== minute) { minute = m; used = 0; }
  if (++used > PER_MINUTE) return fail("Many gifts are opening right now. Try again in a minute.", 429);
  if (req.headers.get(process.env.COUNTRY_HEADER ?? "cf-ipcountry")?.toUpperCase() === "US") return fail("Nest is not available in the US.", 451);
  const b = (await req.json().catch(() => ({}))) as { code?: string; account?: string; to?: string; private?: boolean };
  const code = b.code?.toUpperCase() ?? "";
  if (!CODE.test(code)) return fail("That gift code is not one of ours.", 404);
  if (!b.account || !isAddress(b.account) || !b.to || !isAddress(b.to)) return fail("Sign in first.");
  const r = await claimGift({ code, account: b.account, to: b.to, privately: !!b.private });
  if ("error" in r) return fail(r.error, r.status);
  accountCache.delete(b.account.toLowerCase());
  return NextResponse.json(r);
}
