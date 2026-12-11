import { NextResponse } from "next/server";
import { decodeAbiParameters, decodeFunctionResult, encodeFunctionData, isAddress, type Hex } from "viem";
import { publicClient, SELLER, SPM, spmAbi } from "@/lib/chain";
import { accountCache, getDb } from "@/lib/db";
import { STOCKS } from "@/lib/stocks";

// A sell order the wallet signed (from /api/sell). Checked here, then queued for Nest's operator, which approves it at
// Coinbase's permission manager and has NestSeller carry it out, paying the gas. GET tells the app how it went.
export const dynamic = "force-dynamic";

type Permission = { account: Hex; spender: Hex; token: Hex; allowance: string; period: number; start: number; end: number; salt: string; extraData: Hex };
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const A_DAY = 10; // orders an account may queue a day: each costs Nest two transactions

export async function POST(req: Request) {
  if (!SELLER) return fail("Selling from Nest is not switched on yet.", 503);
  const b = (await req.json().catch(() => ({}))) as { signature?: Hex; permission?: Permission };
  const p = b.permission;
  if (!p || !b.signature || !isAddress(p.account) || !isAddress(p.token)) return fail("Missing the signed order.");
  const stock = STOCKS.find((s) => s.token.toLowerCase() === p.token.toLowerCase());
  const now = Math.floor(Date.now() / 1000);
  // The contract checks all of this too; checked here so a bad order never costs the operator a transaction.
  if (p.spender.toLowerCase() !== SELLER.toLowerCase() || !stock || p.end <= now || p.end - p.start > p.period || p.end - now > 2 * 3600)
    return fail("This order is not one Nest can carry out. Price the sale again.");
  let min: bigint, hash: Hex;
  try {
    [min] = decodeAbiParameters([{ type: "uint256" }], p.extraData);
    const struct = { ...p, allowance: BigInt(p.allowance), salt: BigInt(p.salt) };
    hash = await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "getHash", args: [struct] });
    // Coinbase's own check of the signature: it reverts on a bad one and returns false for one already revoked.
    const { data } = await publicClient.call({ to: SPM, data: encodeFunctionData({ abi: spmAbi, functionName: "approveWithSignature", args: [struct, b.signature] }) });
    if (!data || !decodeFunctionResult({ abi: spmAbi, functionName: "approveWithSignature", data })) throw new Error();
  } catch {
    return fail("The wallet signature did not check out. Try again.");
  }
  const account = p.account.toLowerCase(), db = getDb();
  if ((db.prepare("SELECT COUNT(*) AS n FROM sales WHERE account = ? AND created_at > ?").get(account, Date.now() - 86_400_000) as { n: number }).n >= A_DAY)
    return fail("That is the most sales Nest carries out for one wallet in a day. Try again tomorrow.", 429);
  db.prepare("INSERT OR IGNORE INTO sales (hash, account, ticker, units, min_usdc, permission, signature, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
    .run(hash, account, stock.ticker, Number(p.allowance), Number(min), JSON.stringify(p), b.signature, Date.now(), Date.now());
  accountCache.delete(account);
  return NextResponse.json({ hash });
}

export async function GET(req: Request) {
  const hash = new URL(req.url).searchParams.get("hash");
  const row = hash ? getDb().prepare("SELECT status, tx_hash, proceeds, reason FROM sales WHERE hash = ?").get(hash) as { status: string; tx_hash: string | null; proceeds: number | null; reason: string | null } | undefined : undefined;
  if (!row) return fail("No such order.", 404);
  return NextResponse.json({ status: row.status, tx: row.tx_hash, proceeds: row.proceeds === null ? null : row.proceeds / 1e6, reason: row.reason });
}
