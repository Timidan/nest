import { NextResponse } from "next/server";
import { isAddress, type Hex } from "viem";
import { erc20Abi, publicClient, USDC } from "@/lib/chain";
import { getDb } from "@/lib/db";

// Each private link's state, asked by box address only: whether the payout worker serves it now, and how much its
// clients have paid in (what waits at the address plus the notes it became). All of it is public on chain except
// "ready"; nothing here names a wallet or says when a note is paid out.
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { boxes } = (await req.json().catch(() => ({}))) as { boxes?: string[] };
  if (!Array.isArray(boxes) || boxes.length > 50 || !boxes.every((b) => typeof b === "string" && isAddress(b))) return NextResponse.json({ error: "Send up to 50 box addresses." }, { status: 400 });
  const db = getDb();
  const rows = boxes.map((b) => db.prepare("SELECT b.box, b.ok, COALESCE(SUM(l.amount), 0) AS notes FROM boxes b LEFT JOIN leaves l ON l.box_hash = b.box_hash WHERE b.box = ? GROUP BY b.box").get(b.toLowerCase()) as { box: Hex; ok: number | null; notes: number } | undefined)
    .filter((r) => !!r); // only boxes made here: this is not a balance lookup for any address
  const waiting = await publicClient.multicall({ contracts: rows.map((r) => ({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [r.box] }) as const) });
  return NextResponse.json(rows.map((r, i) => {
    const atBox = waiting[i].status === "success" ? Number(waiting[i].result) : 0; // not yet swept, or under $5 left by a sweep
    // Each note's position and size: public (the pool's Deposit events). Only the link's owner can tell which are paid.
    const notes = db.prepare("SELECT l.idx AS i, l.amount AS a FROM leaves l JOIN boxes b ON b.box_hash = l.box_hash WHERE b.box = ? ORDER BY l.idx").all(r.box) as { i: number; a: number }[];
    return { box: r.box, ready: !!r.ok && r.ok > Date.now() - 3_600_000, received: atBox + r.notes, waiting: atBox, notes };
  }));
}
