import { NextResponse } from "next/server";
import { isAddress, type Hex } from "viem";
import { erc20Abi, publicClient, USDC } from "@/lib/chain";
import { getDb } from "@/lib/db";

// What a pay page has received since it opened: the USDC transferred to its address after block `from`. Without
// `from` it returns only the current block, where the page starts counting. Public chain data, answered only for
// addresses that have a pay page (a Nest account or a private link), so this is not a log search for any address.
export const dynamic = "force-dynamic";
const MAX_BLOCKS = 432_000n; // a day of Base blocks at 200 ms: a page left open longer starts counting from a day ago
const CHUNK = 50_000n; // the most the RPC searches at once, reached by a page left open for under three hours

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const to = q.get("to")?.toLowerCase();
  if (!to || !isAddress(to)) return NextResponse.json({ error: "Give an address." }, { status: 400 });
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM accounts WHERE address = ?").get(to) && !db.prepare("SELECT 1 FROM boxes WHERE box = ?").get(to))
    return NextResponse.json({ error: "No pay page uses this address." }, { status: 404 });
  const block = await publicClient.getBlockNumber({ cacheTime: 0 });
  if (!q.get("from") || !/^\d+$/.test(q.get("from")!)) return NextResponse.json({ block: block.toString(), received: 0 });
  let from = BigInt(q.get("from")!) + 1n;
  if (from < block - MAX_BLOCKS) from = block - MAX_BLOCKS;
  if (from > block) return NextResponse.json({ block: block.toString(), received: 0 });
  let received = 0;
  for (; from <= block; from += CHUNK) {
    const logs = await publicClient.getContractEvents({ address: USDC, abi: erc20Abi, eventName: "Transfer", args: { to: to as Hex }, fromBlock: from, toBlock: from + CHUNK - 1n < block ? from + CHUNK - 1n : block });
    for (const l of logs) received += Number(l.args.value ?? 0n);
  }
  return NextResponse.json({ block: block.toString(), received });
}
