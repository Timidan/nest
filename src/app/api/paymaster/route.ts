import { NextResponse } from "next/server";

// Nest pays the network fee for sales a wallet signs itself. Base Account asks this route for paymaster data
// (ERC-7677); it forwards to Coinbase's paymaster, whose URL carries Nest's key and so stays on the server. What may be
// sponsored is set in the CDP portal: only the stock tokens' approve and the swap router's exactInputSingle.
export const dynamic = "force-dynamic";

const METHODS = new Set(["pm_getPaymasterStubData", "pm_getPaymasterData"]);
// ponytail: one process, so the cap lives in memory; CDP's own spend limits are the real ceiling.
let minute = 0, used = 0;

export async function POST(req: Request) {
  const url = process.env.PAYMASTER_URL;
  if (!url) return NextResponse.json({ error: "No paymaster is set." }, { status: 404 });
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) { minute = now; used = 0; }
  if (++used > 60) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const text = await req.text();
  if (text.length > 20_000) return NextResponse.json({ error: "Too large." }, { status: 413 });
  let body: { method?: string; params?: unknown[] };
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Send JSON-RPC." }, { status: 400 }); }
  if (!METHODS.has(body.method ?? "") || (body.params?.[2] !== "0x2105" && body.params?.[2] !== 8453)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: text });
  return new NextResponse(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
}
