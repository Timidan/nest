import type { Hex } from "viem";
import { nullifierOf } from "./privatepay.ts";

/** A withdrawal proof for one note, made on this machine (Node only, kept out of the browser bundle). The 24 words go
 * straight to PrivatePool.withdraw. zkDir holds withdraw_js/withdraw.wasm and withdraw.zkey from contracts/zk/build.sh. */
export async function proveNote(zkDir: string, n: { root: bigint; wallet: Hex; salt: bigint; index: number; amount: number; path: bigint[] }) {
  const snarkjs = await import("snarkjs");
  const nullifierHash = nullifierOf(n.salt, n.index);
  const input = { root: n.root, nullifierHash, recipient: BigInt(n.wallet), amount: BigInt(n.amount), salt: n.salt, index: n.index, pathElements: n.path };
  const { proof, publicSignals } = await snarkjs.plonk.fullProve(input, `${zkDir}/withdraw_js/withdraw.wasm`, `${zkDir}/withdraw.zkey`);
  const words = (await snarkjs.plonk.exportSolidityCallData(proof, publicSignals)).match(/0x[0-9a-fA-F]+/g)!;
  return { nullifierHash, proof: words.slice(0, 24).map(BigInt) };
}
