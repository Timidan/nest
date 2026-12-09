import { NextResponse } from "next/server";
import { isAddress, type Hex } from "viem";
import { publicClient, sellingMessage } from "@/lib/chain";
import { accountCache, getDb, telegramCode, telegramUnlink } from "@/lib/db";

// Telegram for a Nest account. Connect: the wallet signs a free message, Nest hands back a one-time link to its bot
// (t.me/<bot>?start=<code>, 10 minutes); the bot links the chat when it gets /start <code>. Disconnect: the same,
// signed. The bot's name is what the bot process recorded when it started (src/lib/telegram.ts).
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function signedBy(req: Request, what: "Connect Telegram" | "Disconnect Telegram") {
  const b = (await req.json().catch(() => ({}))) as { account?: string; signedAt?: string; signature?: Hex };
  const account = b.account?.toLowerCase();
  if (!account || !isAddress(account)) return { error: fail("Missing account.") };
  const age = Date.now() - Date.parse(b.signedAt ?? "");
  if (!b.signature || !(age > -60_000 && age < 10 * 60_000)) return { error: fail("Sign the request in your wallet.", 401) };
  const ok = await publicClient.verifyMessage({ address: account, message: sellingMessage(what, account, b.signedAt!), signature: b.signature }).catch(() => false);
  return ok ? { account } : { error: fail("The wallet signature did not check out. Try again.", 401) };
}

export async function POST(req: Request) {
  const bot = (getDb().prepare("SELECT value FROM state WHERE key = 'telegram_bot'").get() as { value: string } | undefined)?.value;
  if (!bot) return fail("Telegram is not set up yet.", 503);
  const r = await signedBy(req, "Connect Telegram");
  if ("error" in r) return r.error;
  if (!getDb().prepare("SELECT 1 FROM permissions WHERE account = ? AND revoked_at IS NULL").get(r.account)) return fail("Turn your rule on first.", 409);
  return NextResponse.json({ url: `https://t.me/${bot}?start=${telegramCode(r.account)}` });
}

export async function DELETE(req: Request) {
  const r = await signedBy(req, "Disconnect Telegram");
  if ("error" in r) return r.error;
  telegramUnlink({ account: r.account });
  accountCache.delete(r.account);
  return NextResponse.json({ ok: true });
}
