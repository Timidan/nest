import { getContractAddress, pad, parseAbi, toHex, type Hex } from "viem";
import { poseidon2 } from "./poseidon2.ts";

// The private pay-in pool, shared by the browser (making a box), the payout worker and the recovery script.
// A box is made for boxHash = Poseidon(wallet, salt). Its address is CREATE2(pool, boxHash, PayBox's initcode), so the
// browser can work it out alone; nothing on chain names the wallet.

export const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const LEVELS = 20;

export const poolAbi = parseAbi([
  "function sweep(uint256 boxHash) returns (uint256 notes)",
  "function withdraw(uint256[24] proof, uint256 root, uint256 nullifierHash, address recipient, uint256 amount)",
  "function root() view returns (uint256)",
  "function held() view returns (uint256)",
  "function ceiling() view returns (uint256)",
  "function boxCodeHash() view returns (bytes32)",
  "function spent(uint256) view returns (bool)",
  "function leftover(uint256) view returns (uint256)",
  "function knownRoot(uint256) view returns (bool)",
  "event Deposit(uint256 indexed boxHash, uint256 leaf, uint256 index, uint256 amount, uint256 root)",
]);

/** A fresh secret salt: 31 random bytes, so it is always below the field. */
export function newSalt(): bigint {
  const b = crypto.getRandomValues(new Uint8Array(31));
  return BigInt(toHex(b));
}

export const boxHashOf = (wallet: Hex, salt: bigint) => poseidon2(BigInt(wallet), salt);
export const nullifierOf = (salt: bigint, index: number) => poseidon2(salt, BigInt(index));
export const boxAddress = (pool: Hex, boxHash: bigint, boxCodeHash: Hex) =>
  getContractAddress({ opcode: "CREATE2", from: pool, salt: pad(toHex(boxHash), { size: 32 }), bytecodeHash: boxCodeHash });

/** Seals (wallet, salt, payout choice) to the payout worker's public key (RSA-OAEP-256, SPKI, base64) with Web Crypto,
 * in the browser that made the box, so the site stores it but cannot read it. The worker opens it (sealed.ts). */
export async function seal(publicKeyB64: string, wallet: string, salt: bigint, prompt: boolean) {
  const key = await crypto.subtle.importKey("spki", Uint8Array.from(atob(publicKeyB64), (c) => c.charCodeAt(0)), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const sealed = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, new TextEncoder().encode(JSON.stringify({ w: wallet, s: salt.toString(), p: prompt ? 1 : 0 })));
  return btoa(String.fromCharCode(...new Uint8Array(sealed)));
}

/** The fixed-depth tree PrivatePool keeps: empty leaf 0, empty parents hashed upward. */
export function treeOf(leaves: bigint[]) {
  const zeros = [0n];
  for (let i = 1; i <= LEVELS; i++) zeros.push(poseidon2(zeros[i - 1], zeros[i - 1]));
  const layers = [leaves];
  for (let l = 0; l < LEVELS; l++) {
    const cur = layers[l], next: bigint[] = [];
    for (let i = 0; i < Math.ceil(cur.length / 2); i++) next.push(poseidon2(cur[2 * i], cur[2 * i + 1] ?? zeros[l]));
    layers.push(next);
  }
  return {
    root: layers[LEVELS][0] ?? zeros[LEVELS],
    pathOf: (index: number) => Array.from({ length: LEVELS }, (_, l) => layers[l][(index >> l) ^ 1] ?? zeros[l]),
  };
}
