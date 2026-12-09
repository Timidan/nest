// Builds the pool test's fixture: a $437.52 payment into one box becomes notes 100, 100, 100, 100, 20, 10, 5 at
// indices 0-6, and $2.52 waits in the box. The tree is rebuilt here exactly as PrivatePool inserts it, and
// real PLONK proofs are made for two notes (index 6, a non-leftmost path, and index 0).
// Run from the repo root after contracts/zk/build.sh: node contracts/zk/fixture.mjs
import { writeFileSync } from "node:fs";
import { buildPoseidon } from "circomlibjs";
import * as snarkjs from "snarkjs";

const LEVELS = 20;
const B = "contracts/zk/build/withdraw";
const poseidon = await buildPoseidon();
const H = (xs) => poseidon.F.toObject(poseidon(xs));

const recipient = BigInt("0xA11CE00000000000000000000000000000000001");
const salt = 0x1f2e3d4c5b6a79880123456789abcdef0123456789abcdef0123456789abcdn; // fixed for a reproducible fixture
const boxHash = H([recipient, salt]);
const amounts = [100e6, 100e6, 100e6, 100e6, 20e6, 10e6, 5e6].map(BigInt); // $435 of $437.52, largest first; $5 and up for a box of $5 or more
const leaves = amounts.map((a, i) => H([boxHash, a, BigInt(i)]));

// Fixed-depth tree, empty leaf 0, empty parents hashed upward (as PrivatePool's constructor and _insert).
const zeros = [0n];
for (let i = 1; i <= LEVELS; i++) zeros.push(H([zeros[i - 1], zeros[i - 1]]));
const layers = [leaves];
for (let l = 0; l < LEVELS; l++) {
  const cur = layers[l], next = [];
  for (let i = 0; i < Math.ceil(cur.length / 2); i++) next.push(H([cur[2 * i], cur[2 * i + 1] ?? zeros[l]]));
  layers.push(next);
}
const root = layers[LEVELS][0];
const pathOf = (index) => Array.from({ length: LEVELS }, (_, l) => layers[l][(index >> l) ^ 1] ?? zeros[l]);

const proofs = [];
for (const index of [6, 0]) {
  const nullifierHash = H([salt, BigInt(index)]);
  const input = { root, nullifierHash, recipient, amount: amounts[index], salt, index, pathElements: pathOf(index) };
  const { proof, publicSignals } = await snarkjs.plonk.fullProve(input, `${B}/withdraw_js/withdraw.wasm`, `${B}/withdraw.zkey`);
  const vk = JSON.parse(await import("node:fs").then((fs) => fs.readFileSync(`${B}/verification_key.json`, "utf8")));
  if (!(await snarkjs.plonk.verify(vk, publicSignals, proof))) throw new Error(`proof for note ${index} does not verify`);
  const calldata = await snarkjs.plonk.exportSolidityCallData(proof, publicSignals);
  const words = calldata.match(/0x[0-9a-fA-F]+/g); // "[24 proof words][4 public signals]"
  proofs.push({ index, amount: amounts[index].toString(), nullifierHash: nullifierHash.toString(), proof: words.slice(0, 24).map((x) => BigInt(x).toString()) });
  console.log(`note ${index}: proof verifies off chain`);
}

const s = (x) => x.toString();
writeFileSync("contracts/test/fixtures/pool.json", JSON.stringify({
  recipient: "0xA11CE00000000000000000000000000000000001", boxHash: s(boxHash), root: s(root), emptyRoot: s(zeros[LEVELS]), proofs,
}, null, 2));
console.log("root", root.toString(16), "-> contracts/test/fixtures/pool.json");
process.exit(0);
