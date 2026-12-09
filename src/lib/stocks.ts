// The stock tokens on Base with at least $100k of pool liquidity on 5 Dec 2026 (DexScreener, all Base pools).
// Tokens and feeds come from api.coinbase.com/v1/tokenized-stocks; CIKs from sec.gov/files/company_tickers.json.
export type Stock = { ticker: string; name: string; news: string; token: `0x${string}`; cik: number; navFeed?: `0x${string}` };

export const STOCKS: Stock[] = [
  { ticker: "NVDA", name: "NVIDIA Corporation", news: "Nvidia", token: "0xb20000000000000000000078ee7ce2fE4908108C", cik: 1045810, navFeed: "0x04689a41629776563E6822F76f2e57D148d28513" },
  { ticker: "GOOGL", name: "Alphabet Inc.", news: "Alphabet Google", token: "0xb2000000000000000000002D0BA3164cc74f58B7", cik: 1652044, navFeed: "0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2" },
  { ticker: "AMZN", name: "Amazon.com Inc.", news: "Amazon", token: "0xb200000000000000000000d9192b6B456483C2E8", cik: 1018724, navFeed: "0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295" },
  { ticker: "META", name: "Meta Platforms Inc.", news: "Meta Platforms", token: "0xb2000000000000000000008bC8786B856E61707C", cik: 1326801, navFeed: "0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D" },
  { ticker: "SPCX", name: "Space Exploration Technologies Corp.", news: "SpaceX", token: "0xb2000000000000000000007b9fcbd005511aCBd5", cik: 1181412, navFeed: "0x6A634B235903C4ad6376892180d6fF8612e3Fa68" },
  { ticker: "ANT", name: "Anthropic, PBC", news: "Anthropic", token: "0xb20000000000000000000016e38FD364d271Ba28", cik: 2130357, navFeed: "0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA" },
  { ticker: "SNDK", name: "Sandisk Corporation", news: "Sandisk", token: "0xb200000000000000000000397293Cb8cda9a10c5", cik: 2023554, navFeed: "0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA" },
  { ticker: "MSTR", name: "Strategy Inc.", news: "Strategy MicroStrategy", token: "0xb2000000000000000000004884b426556b92883d", cik: 1050446, navFeed: "0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a" },
  { ticker: "AAPL", name: "Apple Inc.", news: "Apple", token: "0xb200000000000000000000C2e324d24d7eEcd1fb", cik: 320193, navFeed: "0x787f13dEa48Db0897CbCDD985de77809D837F988" },
  { ticker: "MU", name: "Micron Technology Inc.", news: "Micron", token: "0xb200000000000000000000Fd2f87532B90095211", cik: 723125 },
  { ticker: "TSLA", name: "Tesla Inc.", news: "Tesla", token: "0xb2000000000000000000001e800a7f5189430cD0", cik: 1318605, navFeed: "0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4" },
  { ticker: "AMD", name: "Advanced Micro Devices, Inc.", news: "AMD", token: "0xB2000000000000000000000d8Ce462E99ee7A47B", cik: 2488 },
  { ticker: "TTWO", name: "Take-Two Interactive Software, Inc.", news: "Take-Two Interactive", token: "0xB200000000000000000000f720C26062Bc3067Da", cik: 946581 },
  { ticker: "NFLX", name: "Netflix Inc", news: "Netflix", token: "0xb20000000000000000000058B8c947e44011dFE6", cik: 1065280 },
  { ticker: "MSFT", name: "Microsoft Corporation", news: "Microsoft", token: "0xB200000000000000000000Ab99cFa739E253872B", cik: 789019, navFeed: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c" },
  { ticker: "HIMS", name: "Hims & Hers Health, Inc.", news: "Hims & Hers", token: "0xB20000000000000000000043a599976181Bcf336", cik: 1773751 },
  { ticker: "AVGO", name: "Broadcom Inc.", news: "Broadcom", token: "0xB200000000000000000000Fc737aeA6196aB5a4c", cik: 1730168 },
  { ticker: "LLY", name: "Eli Lilly & Co", news: "Eli Lilly", token: "0xB200000000000000000000f1a0F91e34892E4718", cik: 59478 },
  { ticker: "MRNA", name: "Moderna, Inc.", news: "Moderna", token: "0xB200000000000000000000e215e9B76ecBA02468", cik: 1682852 },
  { ticker: "MCD", name: "McDonald's Corporation", news: "McDonald's", token: "0xb200000000000000000000d2f4cf2f7DEBB244BB", cik: 63908 },
  { ticker: "KO", name: "The Coca-Cola Company", news: "Coca-Cola", token: "0xb200000000000000000000ffef181DB6dC5ed6A3", cik: 21344 },
  { ticker: "LITE", name: "Lumentum Holdings Inc", news: "Lumentum", token: "0xB200000000000000000000eDA6C2c6F11E0F838f", cik: 1633978 },
  { ticker: "BE", name: "Bloom Energy Corporation", news: "Bloom Energy", token: "0xb20000000000000000000016f9dfe862feBA122b", cik: 1664703 },
  { ticker: "PLTR", name: "Palantir Technologies Inc.", news: "Palantir", token: "0xb2000000000000000000007d16372840dF4dAbbe", cik: 1321655 },
];

// Accepts "NVDA", "nvda", "NVDAc" or "$NVDAc".
export const bySymbol = (t: string) => STOCKS.find((s) => s.ticker === t.replace(/^\$/, "").replace(/c$/, "").toUpperCase());
