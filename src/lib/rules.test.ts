import { test } from "node:test";
import assert from "node:assert/strict";
import { planInvestment } from "./rules.ts";

const rule = { keepBps: 8000, stocks: ["NVDA", "ANT"], weeklyCap: 20_000_000 };

test("splits a payment by the rule, evenly across the stocks", () => {
  const plan = planInvestment(100_000_000, rule, 0); // $100 at 80/20 with a $20 weekly cap
  assert.deepEqual(plan.legs, [{ ticker: "NVDA", usdcIn: 10_000_000 }, { ticker: "ANT", usdcIn: 10_000_000 }]);
  assert.equal(plan.kept, 80_000_000);
});

test("stops at the weekly limit and keeps what is too small to buy", () => {
  assert.equal(planInvestment(100_000_000, rule, 20_000_000).legs.length, 0); // limit already used
  const small = planInvestment(750_000, { ...rule, keepBps: 7500 }, 0); // $0.75 at 25% = $0.1875: still two buys
  assert.deepEqual(small.legs, [{ ticker: "NVDA", usdcIn: 93_750 }, { ticker: "ANT", usdcIn: 93_750 }]);
  assert.equal(small.kept, 562_500);
  assert.equal(planInvestment(40_000, rule, 0).legs.length, 0); // $0.04 at 20% = under a cent: kept as USDC
  const short = planInvestment(100_000_000, rule, 0, 0, {}, 5_000_000); // $20 wanted, but the wallet holds only $5
  assert.equal(short.legs.reduce((s, l) => s + l.usdcIn, 0), 5_000_000);
});

test("sends new money to the stocks furthest below their target weight", () => {
  const weighted = { ...rule, weights: { NVDA: 3, ANT: 1 } }; // 75/25
  const plan = planInvestment(100_000_000, weighted, 0, 0, { NVDA: 30_000_000 }); // $20 to invest, $30 of NVDA held
  assert.deepEqual(plan.legs, [{ ticker: "ANT", usdcIn: 12_500_000 }, { ticker: "NVDA", usdcIn: 7_500_000 }]); // ends at $37.50 / $12.50
  assert.equal(plan.kept + plan.legs.reduce((s, l) => s + l.usdcIn, 0), 100_000_000);
});
