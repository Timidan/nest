import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { poseidon2 } from "./poseidon2.ts";

// The vectors were made by contracts/zk/hashcheck.mjs, which checks the circuit against circomlibjs, and the pool
// checks them in contracts/test/PoseidonAgreement.t.sol. This makes the browser's hash the fourth to agree.
test("the browser's Poseidon matches the circuit, circomlibjs and the pool", () => {
  for (const v of JSON.parse(readFileSync("contracts/test/fixtures/poseidon.json", "utf8"))) assert.equal(poseidon2(BigInt(v.a), BigInt(v.b)), BigInt(v.h2));
});
