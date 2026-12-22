import { test } from "node:test";
import assert from "node:assert/strict";
import { amountIn } from "./amount.ts";

test("reads an amount the way it was typed, with a dot or a comma", () => {
  const typed = { "": 0, ".": 0, "0,": 0, "12": 12, "12.": 12, ".5": 0.5, "0.29": 0.29, "1.509": 1.5, "12,5": 12.5, "12,50": 12.5, ",50": 0.5, "0,505": 0.5, "1,500": 1500, "12,505": 12505,
    ",500": 500, "1,500.25": 1500.25, "1,24.56": 124.56, "1,000,000": 1e6, "1,50,000": 150000, "1,5000": 15000 };
  for (const [text, dollars] of Object.entries(typed)) assert.equal(amountIn(text), dollars, JSON.stringify(text));
});

test("does not guess at what is not an amount", () => {
  for (const text of ["1.500,00", "25.00.5", "1.5,0", "1e3", "-5"]) assert.ok(Number.isNaN(amountIn(text)), text);
});
