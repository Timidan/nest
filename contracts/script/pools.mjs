// Finds each stock token's deepest USDC pool on Aerodrome Slipstream, straight from the factory, and checks its
// price against the stock's Chainlink feed. Writes src/lib/pools.ts. Read-only: eth_call only.
// Usage: node contracts/script/pools.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, http, parseAbi, formatUnits } from "viem";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL ?? "https://base-rpc.publicnode.com";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const CL_FACTORY = "0x9CB220581b91b0C83223012FE69688b92aD07a76";
const TICK_SPACINGS = [1, 10, 50, 100, 200, 2000];
const client = createPublicClient({ chain: base, transport: http(RPC), batch: { multicall: true } });

const factoryAbi = parseAbi(["function getPool(address,address,int24) view returns (address)"]);
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)"]);
const poolAbi = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, bool)", "function token0() view returns (address)"]);
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)", "function decimals() view returns (uint8)", "function description() view returns (string)"]);

// The stock list is TypeScript; pull the fields we need out of it rather than keeping a second copy.
const src = readFileSync(new URL("../../src/lib/stocks.ts", import.meta.url), "utf8");
const stocks = [...src.matchAll(/ticker: "(\w+)".*?token: "(0x\w+)".*?(?:navFeed: "(0x\w+)")?\s*},/g)].map(([, ticker, token, feed]) => ({ ticker, token, feed }));

const rows = [];
for (const s of stocks) {
  const pools = await Promise.all(TICK_SPACINGS.map((ts) => client.readContract({ address: CL_FACTORY, abi: factoryAbi, functionName: "getPool", args: [USDC, s.token, ts] }).then((p) => ({ ts, pool: p }))));
  let best = null;
  for (const { ts, pool } of pools.filter((p) => p.pool !== "0x0000000000000000000000000000000000000000")) {
    const [usdcBal, stockBal, slot0, token0] = await Promise.all([
      client.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [pool] }),
      client.readContract({ address: s.token, abi: erc20, functionName: "balanceOf", args: [pool] }),
      client.readContract({ address: pool, abi: poolAbi, functionName: "slot0" }),
      client.readContract({ address: pool, abi: poolAbi, functionName: "token0" }),
    ]);
    const usdcIsToken0 = token0.toLowerCase() === USDC.toLowerCase();
    const p = (Number(slot0[0]) / 2 ** 96) ** 2; // token1 per token0, raw units
    const price = (usdcIsToken0 ? 1 / p : p) * 100; // USDC per stock token: USDC has 6 decimals, stock tokens 8
    const depth = Number(formatUnits(usdcBal, 6)) + Number(formatUnits(stockBal, 8)) * price;
    if (!best || depth > best.depth) best = { pool, ts, usdcIsToken0, price, depth };
  }
  let ref = null; // the feed's latest price and age; s.feed stays the feed's address
  if (s.feed) {
    const [round, decimals, description, tokenDecimals] = await Promise.all([
      client.readContract({ address: s.feed, abi: feedAbi, functionName: "latestRoundData" }),
      client.readContract({ address: s.feed, abi: feedAbi, functionName: "decimals" }),
      client.readContract({ address: s.feed, abi: feedAbi, functionName: "description" }),
      client.readContract({ address: s.token, abi: erc20, functionName: "decimals" }),
    ]);
    ref = { price: Number(formatUnits(round[1], decimals)), ageHours: (Date.now() / 1000 - Number(round[3])) / 3600, description, tokenDecimals };
  }
  rows.push({ ...s, best, ref });
  const gap = best && ref ? ((best.price / ref.price - 1) * 100).toFixed(2) + "%" : "-";
  console.log(`${s.ticker.padEnd(5)} ${best ? `${best.pool} ts=${String(best.ts).padEnd(4)} depth $${Math.round(best.depth).toLocaleString().padStart(9)} pool $${best.price.toFixed(2).padStart(8)}` : "no USDC pool".padEnd(80)} feed ${ref ? `$${ref.price.toFixed(2)} (${ref.ageHours.toFixed(1)}h old)` : "none"} gap ${gap}`);
}

// A stock goes to the deploy script only if what the router assumes about it holds on Base right now: 8 token
// decimals (the router's price floor is written for that; the router refuses another figure, but a local run of the
// deploy script cannot call a stock token to find out), the feed Coinbase lists for this token, a feed whose name is
// this ticker, and a pool price within 5% of that feed. A wrong
// pairing would give the router a wrong floor, so this stops instead of writing it. (Over a weekend a pool can
// honestly sit more than 5% from Friday's feed: run this while the market is open.)
// Coinbase's own list of which price feed belongs to which stock token: every pairing must match it exactly.
const listed = await fetch("https://api.coinbase.com/v1/tokenized-stocks/nav-feeds").then((r) => (r.ok ? r.json() : null)).catch(() => null);
if (!listed?.nav_feeds?.length) { console.error("\nNothing written. Coinbase's list of price feeds could not be read; try again."); process.exit(1); }
const coinbase = new Map(listed.nav_feeds.map((f) => [f.contract_address.toLowerCase(), f.nav_feed_address.toLowerCase()]));
const wrong = rows.filter((r) => r.best && r.ref).flatMap((r) => [
  r.ref.tokenDecimals !== 8 && `${r.ticker}: the token has ${r.ref.tokenDecimals} decimals; the router's floor assumes 8`,
  !new RegExp(`\\b${r.ticker}\\b`).test(r.ref.description.toUpperCase()) && `${r.ticker}: its feed calls itself "${r.ref.description}"`,
  coinbase.get(r.token.toLowerCase()) !== r.feed.toLowerCase() && `${r.ticker}: Coinbase lists ${coinbase.get(r.token.toLowerCase()) ?? "no feed"} for this token, not ${r.feed}`,
  Math.abs(r.best.price / r.ref.price - 1) > 0.05 && `${r.ticker}: the pool price is ${((r.best.price / r.ref.price - 1) * 100).toFixed(1)}% from its feed`,
].filter(Boolean));
if (wrong.length) { console.error("\nNothing written. The stock list has a pairing the router's price floor would be wrong for:\n  " + wrong.join("\n  ")); process.exit(1); }

const out = rows.filter((r) => r.best);
const ts = `// Generated by contracts/script/pools.mjs on ${new Date().toISOString()} from Base mainnet. Do not edit by hand.
// Each stock's deepest USDC pool on Aerodrome Slipstream (from the factory), and its depth in USD at generation time.
export type PoolInfo = { pool: \`0x\${string}\`; tickSpacing: number; usdcIsToken0: boolean; depthUsd: number };

export const POOLS: Record<string, PoolInfo> = {
${out.map((r) => `  ${r.ticker}: { pool: "${r.best.pool}", tickSpacing: ${r.best.ts}, usdcIsToken0: ${r.best.usdcIsToken0}, depthUsd: ${Math.round(r.best.depth)} },`).join("\n")}
};
`;
writeFileSync(new URL("../../src/lib/pools.ts", import.meta.url), ts);
// The deploy script allowlists only pools the router can hold to a Chainlink price: stocks with a feed.
const forDeploy = out.filter((r) => r.feed).map((r) => ({ feed: r.feed, pool: r.best.pool, ticker: r.ticker, token: r.token }));
writeFileSync(new URL("./pools.json", import.meta.url), JSON.stringify(forDeploy, null, 2) + "\n");
console.log(`\nwrote src/lib/pools.ts: ${out.length} of ${rows.length} stocks have a USDC pool; contracts/script/pools.json: ${forDeploy.length} with a feed`);
