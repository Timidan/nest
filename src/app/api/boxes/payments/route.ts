import { NextResponse } from "next/server";
import { isAddress, type Hex } from "viem";
import { erc20Abi, publicClient, USDC } from "@/lib/chain";
import { getDb } from "@/lib/db";

// Every USDC payment into one private link since it was made: amount, transaction and time. Public chain data, asked by
// box address only and answered only for boxes made here. Times come from block numbers at Base's measured block rate
// (200 ms in Dec 2026; measured, not assumed, since Base has changed it before).
export const dynamic = "force-dynamic";
const CHUNK = 50_000n; // what the payout worker scans with on the same RPC
const cache = new Map<string, { at: number; rows: { at: number; amount: number; tx: Hex }[] }>();

export async function GET(req: Request) {
  const box = new URL(req.url).searchParams.get("box")?.toLowerCase();
  if (!box || !isAddress(box)) return NextResponse.json({ error: "Give a box address." }, { status: 400 });
  const hit = cache.get(box);
  if (hit && Date.now() - hit.at < 30_000) return NextResponse.json({ payments: hit.rows });
  const made = getDb().prepare("SELECT created_at FROM boxes WHERE box = ?").get(box) as { created_at: number } | undefined;
  if (!made) return NextResponse.json({ error: "No private link uses this address." }, { status: 404 });
  const top = await publicClient.getBlock({ blockTag: "latest" });
  const back = await publicClient.getBlock({ blockNumber: top.number - 100_000n });
  const msPerBlock = (Number(top.timestamp - back.timestamp) * 1000) / 100_000;
  const latest = top.number, now = Number(top.timestamp) * 1000;
  let from = latest - BigInt(Math.ceil((now - made.created_at) / msPerBlock)) - 3_000n; // a little before the link was made
  const rows: { at: number; amount: number; tx: Hex }[] = [];
  for (; from <= latest; from += CHUNK) {
    const to = from + CHUNK - 1n < latest ? from + CHUNK - 1n : latest;
    const logs = await publicClient.getContractEvents({ address: USDC, abi: erc20Abi, eventName: "Transfer", args: { to: box as Hex }, fromBlock: from, toBlock: to });
    for (const l of logs) rows.push({ at: Math.round(now - Number(latest - l.blockNumber) * msPerBlock), amount: Number(l.args.value ?? 0n), tx: l.transactionHash });
  }
  rows.reverse(); // newest first
  cache.set(box, { at: now, rows });
  return NextResponse.json({ payments: rows });
}
