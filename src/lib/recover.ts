// Recovery without Nest: pays every unpaid note of a private pay link to its wallet, using only the recovery file the
// user saved, Base's public record and the published circuit files. Anyone can send the transactions (the pool only
// ever pays the wallet the proof names), so RECOVER_KEY can be any key with a little ETH on Base.
// Order matters: notes already in the pool are paid first, then money still in the box is swept (if the pool has room
// and is not paused) and its new notes paid, until nothing moves. A blocked sweep only leaves money waiting in the box.
// Usage: BASE_RPC_URL=<rpc> RECOVER_KEY=<key> POOL_FROM_BLOCK=<pool deployment block> ZK_DIR=<dir with withdraw_js/withdraw.wasm and withdraw.zkey> \
//        node src/lib/recover.ts nest-private-link-<client>.json
// Without RECOVER_KEY it only reports what it would do. Use a gas key that is not your Nest wallet and has never paid
// it: the key that sweeps and pays is public, and your own would tie you to this box.
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { builderSuffix, erc20Abi, USDC } from "./chain.ts";
import { boxHashOf, nullifierOf, poolAbi, treeOf } from "./privatepay.ts";
import { proveNote } from "./prove.ts";

const file = JSON.parse(readFileSync(process.argv[2], "utf8")) as { pool: Hex; wallet: Hex; salt: string; boxHash: string; box: Hex };
const salt = BigInt(file.salt), boxHash = BigInt(file.boxHash);
if (boxHashOf(file.wallet, salt) !== boxHash) throw new Error("this file's wallet and salt do not make its box");
const rpc = process.env.BASE_RPC_URL ?? "https://base-rpc.publicnode.com";
const client = createPublicClient({ chain: base, transport: http(rpc) });
const key = process.env.RECOVER_KEY as Hex | undefined;
const wallet = key ? createWalletClient({ account: privateKeyToAccount(key), chain: base, transport: http(rpc) }) : undefined;
const FROM = BigInt(process.env.POOL_FROM_BLOCK ?? "0");

/** Every note in the pool up to one block, in order. The rebuilt root must be the pool's root at that same block, so a
 * node that left out recent deposits is caught instead of reporting fewer notes. */
async function scan() {
  const at = await client.getBlockNumber({ cacheTime: 0 }); // never viem's few-second cache: right after a sweep it would miss the new notes
  const leaves: bigint[] = [], ours: { index: number; amount: number }[] = [];
  for (let from = FROM; from <= at; from += 50_000n) {
    const to = from + 49_999n < at ? from + 49_999n : at;
    for (const l of await client.getContractEvents({ address: file.pool, abi: poolAbi, eventName: "Deposit", fromBlock: from, toBlock: to })) {
      if (Number(l.args.index) !== leaves.length) throw new Error("a note is missing; start from the pool's deployment block");
      leaves.push(l.args.leaf!);
      if (l.args.boxHash === boxHash) ours.push({ index: Number(l.args.index), amount: Number(l.args.amount) });
    }
  }
  const tree = treeOf(leaves);
  if (tree.root !== (await client.readContract({ address: file.pool, abi: poolAbi, functionName: "root", blockNumber: at }))) throw new Error("the notes read do not make the pool's current root; try another RPC");
  return { tree, ours };
}

const isSpent = (index: number) => client.readContract({ address: file.pool, abi: poolAbi, functionName: "spent", args: [nullifierOf(salt, index)] });

/** Pays every unpaid note. A note counts as paid only when the pool shows it spent (a replaced transaction's receipt
 * proves nothing), and one that fails does not stop the others. Returns how many are still unpaid. */
async function payNotes() {
  const { tree, ours } = await scan();
  let paid = 0, unpaid = 0;
  for (const n of ours) {
    if (await isSpent(n.index)) continue;
    try {
      const p = await proveNote(process.env.ZK_DIR ?? "contracts/zk/build/withdraw", { root: tree.root, wallet: file.wallet, salt, index: n.index, amount: n.amount, path: tree.pathOf(n.index) });
      if (!wallet) { unpaid++; console.log(`note ${n.index}: $${n.amount / 1e6} can be paid to ${file.wallet} (set RECOVER_KEY to send)`); continue; }
      const hash = await wallet.writeContract({ address: file.pool, abi: poolAbi, functionName: "withdraw", args: [p.proof as never, tree.root, p.nullifierHash, file.wallet, BigInt(n.amount)], dataSuffix: builderSuffix() });
      await client.waitForTransactionReceipt({ hash });
      if (await isSpent(n.index)) { paid++; console.log(`note ${n.index}: $${n.amount / 1e6} paid to ${file.wallet}`); }
      else { unpaid++; console.log(`note ${n.index}: not paid yet; run again`); }
    } catch (e) {
      unpaid++;
      console.log(`note ${n.index}: could not be paid this time (${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message}); run again`);
    }
  }
  console.log(`${ours.length} notes for this link, ${paid} paid now${unpaid ? `, ${unpaid} still unpaid` : ""}`);
  return unpaid;
}

/** Sweeps the box once if it can. Returns true only if new notes were made. */
async function sweep() {
  const waiting = await client.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [file.box] });
  // As PrivatePool.sweep: a box of $5 or more, or under that, at least a cent paid in since its leftover.
  const kept = waiting >= 5_000_000n ? 0n : await client.readContract({ address: file.pool, abi: poolAbi, functionName: "leftover", args: [boxHash] });
  if (waiting - kept < 10_000n) return false;
  if (!wallet) { console.log(`$${Number(waiting) / 1e6} is waiting in the box (set RECOVER_KEY to sweep it)`); return false; }
  try {
    const { request } = await client.simulateContract({ account: wallet.account, address: file.pool, abi: poolAbi, functionName: "sweep", args: [boxHash] });
    const r = await client.waitForTransactionReceipt({ hash: await wallet.writeContract({ ...request, dataSuffix: builderSuffix() }) });
    if (r.status !== "success") return false;
    console.log(`swept $${Number(waiting - (await client.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [file.box] }))) / 1e6} from the box`);
    return true;
  } catch (e) {
    console.log(`$${Number(waiting) / 1e6} stays in the box for now: the pool will not take it (${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message}). Run again later.`);
    return false;
  }
}

let unpaid = await payNotes();
for (let i = 0; i < 10 && (await sweep()); i++) unpaid = await payNotes();
const left = await client.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [file.box] });
if (unpaid || left > 0n) console.log(`Not finished: ${unpaid} notes unpaid, $${Number(left) / 1e6} still in the box${left > 0n && left < 5_000_000n ? " (under $5: it moves once the box holds $5, so paying in the difference brings all of it back)" : ""}. Run again later.`);
else console.log("Done: every note of this link is paid and the box is empty.");
process.exit(0);
