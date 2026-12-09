// Checks a deployed PrivatePool against this repo's reviewed build before any money goes in: the verifier and both
// Poseidon libraries byte for byte, the pool's code byte for byte apart from its constructor-set values and linked
// library addresses, and those values themselves (USDC, verifier, ceiling, pauser, box code hash). Reads only.
// Run after (cd contracts && forge build):
//   BASE_RPC_URL=<rpc> POOL=<pool address> CEILING=<dollars> PAUSER=<pauser address> node contracts/script/check-pool.mjs
import { readFileSync } from "node:fs";
import { createPublicClient, getAddress, http, keccak256, parseAbi } from "viem";
import { base } from "viem/chains";

const root = new URL("../..", import.meta.url).pathname;
const art = (file, name) => JSON.parse(readFileSync(`${root}contracts/out/${file}/${name}.json`, "utf8"));
const client = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL) });
const POOL = getAddress(process.env.POOL), USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
let ok = true;
const check = (what, pass, note = "") => { console.log(`${pass ? "ok      " : "FAILED  "} ${what}${note ? " - " + note : ""}`); ok &&= !!pass; };
const hex = (s) => s.toLowerCase().replace(/^0x/, "");

const pool = art("PrivatePool.sol", "PrivatePool");
const onChain = hex(await client.getCode({ address: POOL }) ?? "0x");
let expected = hex(pool.deployedBytecode.object);
check("the pool has the reviewed code length", onChain.length === expected.length, `${onChain.length / 2} bytes`);

// Linked libraries: read their addresses where the build left placeholders, then check each library's code exactly.
const libs = {};
for (const [, byName] of Object.entries(pool.deployedBytecode.linkReferences ?? {}))
  for (const [name, refs] of Object.entries(byName)) for (const r of refs) {
    const a = onChain.slice(r.start * 2, (r.start + r.length) * 2);
    libs[name] ??= a;
    if (libs[name] !== a) check(`${name} is linked at one address`, false);
    expected = expected.slice(0, r.start * 2) + a + expected.slice((r.start + r.length) * 2);
  }
// A deployed library starts with PUSH20 of its own address (Solidity's guard against being called the wrong way); the
// build has zeros there. Only those 20 bytes may differ.
for (const [name, a] of Object.entries(libs)) {
  const built = hex(art(`${name}.sol`, name).deployedBytecode.object);
  const want = built.startsWith("73" + "0".repeat(40)) ? "73" + a + built.slice(42) : built;
  check(`${name} library matches the build`, hex(await client.getCode({ address: `0x${a}` }) ?? "0x") === want, `0x${a}`);
}
// Constructor-set values: masked here, checked by reading them below.
for (const refs of Object.values(pool.deployedBytecode.immutableReferences ?? {})) for (const r of refs)
  expected = expected.slice(0, r.start * 2) + onChain.slice(r.start * 2, (r.start + r.length) * 2) + expected.slice((r.start + r.length) * 2);
check("the pool's code matches the build (apart from its settings and library addresses)", onChain === expected);

const abi = parseAbi(["function usdc() view returns (address)", "function verifier() view returns (address)", "function ceiling() view returns (uint256)", "function pauser() view returns (address)", "function boxCodeHash() view returns (bytes32)"]);
const read = (fn) => client.readContract({ address: POOL, abi, functionName: fn });
const [usdc, verifier, ceiling, pauser, boxCodeHash] = await Promise.all(["usdc", "verifier", "ceiling", "pauser", "boxCodeHash"].map(read));
check("it holds native USDC", usdc === USDC);
check("its verifier matches the build", hex(await client.getCode({ address: verifier }) ?? "0x") === hex(art("PlonkVerifier.sol", "PlonkVerifier").deployedBytecode.object), verifier);
check("its ceiling is the one intended", ceiling === BigInt(process.env.CEILING) * 1_000_000n, `$${Number(ceiling) / 1e6}`);
check("its pauser is the one intended", pauser === getAddress(process.env.PAUSER), pauser);
check("its payment boxes are the reviewed PayBox", boxCodeHash === keccak256(art("PrivatePool.sol", "PayBox").bytecode.object), boxCodeHash);

// The getters above are not what moves money: the code uses its own embedded copies of each setting (USDC six times, the
// others twice). Every copy must hold the intended value. Solidity numbers declarations in source order, so the
// references sorted by id are usdc, verifier, ceiling, pauser, boxCodeHash.
const word = (x) => (typeof x === "bigint" ? x.toString(16) : hex(x)).padStart(64, "0");
const intended = [word(USDC), word(verifier), word(BigInt(process.env.CEILING) * 1_000_000n), word(getAddress(process.env.PAUSER)), word(keccak256(art("PrivatePool.sol", "PayBox").bytecode.object))];
const ids = Object.keys(pool.deployedBytecode.immutableReferences).map(Number).sort((a, b) => a - b);
check("the pool has the five settings the reviewed source declares", ids.length === 5);
ids.forEach((id, i) => {
  const copies = pool.deployedBytecode.immutableReferences[id].map((r) => onChain.slice(r.start * 2, (r.start + r.length) * 2));
  check(`every embedded copy of ${["USDC", "the verifier", "the ceiling", "the pauser", "the box code hash"][i]} is the intended one`, copies.every((c) => c === intended[i]), `${copies.length} copies`);
});
check("the RPC is Base", (await client.getChainId()) === 8453);
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
