import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { claimGift, giftBox, giftState } from "@/lib/gift";
import { accountCache } from "@/lib/db";

// Gift boxes (src/lib/gift.ts). GET ?account=: whether gifts are open, how many are left, whether this wallet opened
// one. GET ?n=: an opened box's delivery. POST: open the next box, into the claimer's own Nest wallet or one of their
// private pay links. Amounts are never shown before a box is opened.
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
// ponytail: one process, so the per-minute cap lives in memory, like the other routes'.
const PER_MINUTE = 20;
let minute = 0, used = 0;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("n")) return NextResponse.json(giftBox(Number(q.get("n"))));
  const account = q.get("account") ?? undefined;
  return NextResponse.json(giftState(account && isAddress(account) ? account : undefined));
}

export async function POST(req: Request) {
  const m = Math.floor(Date.now() / 60_000);
  if (m !== minute) { minute = m; used = 0; }
  if (++used > PER_MINUTE) return fail("Many gifts are opening right now. Try again in a minute.", 429);
  if (req.headers.get(process.env.COUNTRY_HEADER ?? "cf-ipcountry")?.toUpperCase() === "US") return fail("Nest is not available in the US.", 451);
  const b = (await req.json().catch(() => ({}))) as { account?: string; to?: string; private?: boolean };
  if (!b.account || !isAddress(b.account) || !b.to || !isAddress(b.to)) return fail("Sign in first.");
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const r = await claimGift({ account: b.account, to: b.to, privately: !!b.private, ip });
  if ("error" in r) return fail(r.error, r.status);
  accountCache.delete(b.account.toLowerCase());
  return NextResponse.json(r);
}
