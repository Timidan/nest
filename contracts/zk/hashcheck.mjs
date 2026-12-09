// Hash agreement, step one of the private pool: the circuit (circomlib), the payout worker (circomlibjs) and the pool
// (poseidon-solidity) must give the same Poseidon hashes. This compiles a two-line circuit, computes its witness, compares
// it with circomlibjs, and writes the vectors for the Solidity side (contracts/test/PoseidonAgreement.t.sol).
// Run from the repo root: node contracts/zk/hashcheck.mjs && (cd contracts && forge test --match-contract PoseidonAgreement)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildPoseidon } from "circomlibjs";
import * as snarkjs from "snarkjs";

const R = 21888242871839275222246405745257275088548364400416034343698204186575808495617n; // BN254 scalar field
const out = "contracts/zk/build/hashcheck";
mkdirSync(out, { recursive: true });
execFileSync(".tools/bin/circom", ["contracts/zk/circuits/hashcheck.circom", "--wasm", "-l", "node_modules", "-o", out], { stdio: "inherit" });

const poseidon = await buildPoseidon();
const js = (xs) => poseidon.F.toObject(poseidon(xs));
const vectors = [
  { a: 0x1111111111111111111111111111111111111111n, b: 0x0badc0ffee1234567890abcdef1234567890abcdef1234567890abcdef12345n, c: 5_000_000n },
  { a: R - 1n, b: 0n, c: 1_048_575n },
  { a: 0n, b: 0n, c: 0n },
];

let ok = true;
for (const v of vectors) {
  const wtns = `${out}/w.wtns`;
  await snarkjs.wtns.calculate({ a: v.a, b: v.b, c: v.c }, `${out}/hashcheck_js/hashcheck.wasm`, wtns);
  const w = await snarkjs.wtns.exportJson(wtns); // [1, h2, h3, a, b, c, ...]
  v.h2 = js([v.a, v.b]);
  v.h3 = js([v.a, v.b, v.c]);
  const same = w[1] === v.h2 && w[2] === v.h3;
  ok &&= same;
  console.log(same ? "circuit = circomlibjs" : "MISMATCH", v.h2.toString(16).slice(0, 12), v.h3.toString(16).slice(0, 12));
}
writeFileSync("contracts/test/fixtures/poseidon.json", JSON.stringify(vectors.map((v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.toString()]))), null, 2));
if (!ok) process.exit(1);
console.log("vectors written to contracts/test/fixtures/poseidon.json");
process.exit(0); // snarkjs leaves worker threads running
