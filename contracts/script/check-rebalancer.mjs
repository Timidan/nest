// Checks a deployed NestRebalancer against this repo's reviewed build before anyone signs a sell limit for it: its code
// byte for byte apart from its constructor-set values, and every embedded copy of those values (Nest's router,
// Coinbase's permission manager, USDC). Reads only.
// Run after (cd contracts && forge build): REBALANCER=<address> node contracts/script/check-rebalancer.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createPublicClient, getAddress, http, parseAbi } from "viem";
import { base } from "viem/chains";

const root = new URL("../..", import.meta.url).pathname;
const client = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL ?? "https://mainnet.base.org") });
const REB = getAddress(process.env.REBALANCER);
const ROUTER = "0xac124f448e135DC460ffa08aA8b3C68E7b093c55", SPM = "0xf85210B21cC50302F477BA56686d2019dC9b67Ad", USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const FROZEN = "61de003e81458235e69015121ceeaed263f53fc80353db130ea9cd5a8799d890"; // sha256 of the reviewed source
let ok = true;
const check = (what, pass, note = "") => { console.log(`${pass ? "ok      " : "FAILED  "} ${what}${note ? " - " + note : ""}`); ok &&= !!pass; };
const hex = (s) => s.toLowerCase().replace(/^0x/, "");

check("the local source is the frozen one", createHash("sha256").update(readFileSync(`${root}contracts/src/NestRebalancer.sol`)).digest("hex") === FROZEN);
const art = JSON.parse(readFileSync(`${root}contracts/out/NestRebalancer.sol/NestRebalancer.json`, "utf8"));
const onChain = hex((await client.getCode({ address: REB })) ?? "0x");
let expected = hex(art.deployedBytecode.object);
check("the rebalancer has the reviewed code length", onChain.length === expected.length && onChain.length > 0, `${onChain.length / 2} bytes`);
const refs = art.deployedBytecode.immutableReferences ?? {};
for (const list of Object.values(refs)) for (const r of list)
  expected = expected.slice(0, r.start * 2) + onChain.slice(r.start * 2, (r.start + r.length) * 2) + expected.slice((r.start + r.length) * 2);
check("its code matches the build (apart from its constructor-set values)", onChain === expected);

// Solidity numbers declarations in source order: router, spm, usdc. Every embedded copy must hold the intended value.
const word = (a) => hex(a).padStart(64, "0");
const ids = Object.keys(refs).map(Number).sort((a, b) => a - b);
check("it has the three settings the reviewed source declares", ids.length === 3);
[ROUTER, SPM, USDC].forEach((want, i) => {
  const copies = (refs[ids[i]] ?? []).map((r) => onChain.slice(r.start * 2, (r.start + r.length) * 2));
  check(`every copy of setting ${i + 1} is ${want}`, copies.length > 0 && copies.every((c) => c === word(want)), `${copies.length} copies`);
});
const abi = parseAbi(["function router() view returns (address)", "function spm() view returns (address)", "function usdc() view returns (address)"]);
const [router, spm, usdc] = await Promise.all(["router", "spm", "usdc"].map((fn) => client.readContract({ address: REB, abi, functionName: fn })));
check("it reads Nest's router, Coinbase's permission manager and native USDC", router === ROUTER && spm === SPM && usdc === USDC);
console.log(ok ? "\nPASS: the deployed rebalancer is the reviewed build, wired to Nest's router" : "\nFAIL");
process.exit(ok ? 0 : 1);
