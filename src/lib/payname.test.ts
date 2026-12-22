import { test } from "node:test";
import assert from "node:assert/strict";
import { nameProblem, tidyName } from "./payname.ts";

const use = (raw: string) => nameProblem(tidyName(raw)) === null;

test("takes people's and companies' own names", () => {
  for (const name of ["Kora Studio", "  Kora   Studio ", "José & Søn", "J. Smith-O'Neil", "Full Circle Design", "Nestor", "Basecamp", "株式会社ノラ", "Студия Нора", "ज़ीनत", "0xDev"]) assert.ok(use(name), name);
});

test("refuses names that pose as the service, hide characters or link out", () => {
  for (const name of ["", "K", "x".repeat(41), "Nest", "Nest Support", "Ｎｅｓｔ", "Nést", "Coinbase Help", "BASE", "USDC refund", "kora.studio", "Kora‮Studio", "Kora​Studio", "Kоra", "1500", "Kora\nStudio <b>", "Ne\u3164st", "0x71C7…8976", "BasePay", "Ḱ́́́́ra"]) assert.ok(!use(name), JSON.stringify(name));
});
