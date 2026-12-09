import { NextResponse } from "next/server";
import { getContractAddress, isAddress, isHex, pad, toHex, type Hex } from "viem";
import { POOL } from "@/lib/chain";
import { getDb } from "@/lib/db";
import { FIELD } from "@/lib/privatepay";

// Registers a client's private payment box. The browser made it: it picked the salt, worked out the box's address and
// sealed (wallet, salt, payout choice) to the payout worker's public key. This route never sees the wallet or the salt,
// keeps only what it is sent, and returns nothing about any box.
export const dynamic = "force-dynamic";

const BOX_CODE_HASH = process.env.NEXT_PUBLIC_BOX_CODE_HASH as Hex | undefined; // PrivatePool.boxCodeHash()
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
// ponytail: one process, so the per-minute cap lives in memory; move it to the edge if this ever runs on more than one.
const PER_MINUTE = 20;
let minute = 0, used = 0;

export async function POST(req: Request) {
  if (!POOL || !BOX_CODE_HASH) return fail("Private pay links are not switched on yet.", 503);
  const m = Math.floor(Date.now() / 60_000);
  if (m !== minute) { minute = m; used = 0; }
  if (++used > PER_MINUTE) return fail("Too many new links right now. Try again in a minute.", 429);
  const text = await req.text();
  if (text.length > 2_000) return fail("That request is too large.", 413);
  let b: { box?: string; boxHash?: string; payload?: string };
  try { b = JSON.parse(text); } catch { return fail("Send the box as JSON."); }
  if (!b.box || !isAddress(b.box) || !b.boxHash || !isHex(b.boxHash) || !b.payload || !/^[A-Za-z0-9+/=]{300,700}$/.test(b.payload)) return fail("That box is not well formed.");
  const boxHash = BigInt(b.boxHash);
  if (boxHash === 0n || boxHash >= FIELD) return fail("That box is not well formed.");
  const box = getContractAddress({ opcode: "CREATE2", from: POOL, salt: pad(toHex(boxHash), { size: 32 }), bytecodeHash: BOX_CODE_HASH });
  if (box.toLowerCase() !== b.box.toLowerCase()) return fail("That address is not this box's.");
  getDb().prepare("INSERT OR IGNORE INTO boxes (box, box_hash, payload, created_at) VALUES (?, ?, ?, ?)").run(box.toLowerCase(), toHex(boxHash), b.payload, Date.now());
  return NextResponse.json({ box });
}
