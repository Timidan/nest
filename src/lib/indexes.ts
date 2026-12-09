// Nest's indexes: named baskets at equal weight. The rule editor offers them, the landing page shows them, and the Bankr
// skill's markets file is generated from this list (contracts/script/skill-markets.ts), so all three stay the same.
export type Index = { id: string; name: string; members: string[] };
export const INDEXES: Index[] = [
  { id: "ai", name: "AI", members: ["NVDA", "ANT", "MSFT", "GOOGL"] },
  { id: "big-tech", name: "Big tech", members: ["AAPL", "MSFT", "GOOGL", "AMZN", "META"] },
  { id: "frontier", name: "Frontier", members: ["SPCX", "ANT", "TSLA"] },
];
