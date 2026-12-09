// The payout worker: moves clients' payments through the private pool to the freelancer's Nest wallet. It runs on its
// own, with its own gas key (PAYOUT_KEY), apart from the operator, which only sees USDC land in the wallet and invests it.
// It can never send a note anywhere but the wallet its box was made for: the pool only pays the recipient a proof names,
// and the proof binds that wallet. What it holds that matters is privacy: each box's salt (sealed to BOX_PRIVATE_KEY).
// Every step reads the chain first, so a crash or a restart repeats nothing: a swept box is empty, a paid note is spent.
// Without PAYOUT_KEY it is a dry run: it reads, schedules and proves, and sends nothing.
import { boxKeyFrom, openPayload } from "./sealed.ts";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { builderSuffix, erc20Abi, POOL, publicClient, RPC, USDC } from "./chain.ts";
import { getDb } from "./db.ts";
import { boxAddress, boxHashOf, FIELD, nullifierOf, poolAbi, treeOf } from "./privatepay.ts";
import { proveNote } from "./prove.ts";

const ZK_DIR = process.env.ZK_DIR ?? "contracts/zk/build/withdraw"; // withdraw_js/withdraw.wasm and withdraw.zkey, from contracts/zk/build.sh
const FROM_BLOCK = BigInt(process.env.POOL_FROM_BLOCK ?? "0"); // the block the pool was deployed in
const TICK_MS = Number(process.env.PAYOUT_TICK_MS ?? 30_000);
const SLOT_HOUR = 12; // shared daily payout time, UTC
const HOLD_DAYS = 7; // a note is held back 0 to 6 extra days at random; in a simulation, with one user a payout's payment is identified every time, with 100 users and the hold-back about 1 time in 100
const SCAN_CHUNK = 50_000n;

const key = process.env.PAYOUT_KEY as Hex | undefined;
const account = key ? privateKeyToAccount(key) : undefined;
const wallet = account ? createWalletClient({ account, chain: base, transport: http(RPC) }) : undefined;
const boxKey = process.env.BOX_PRIVATE_KEY ? boxKeyFrom(process.env.BOX_PRIVATE_KEY) : undefined;
const db = getDb();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

type Opened = { box: Hex; boxHash: bigint; wallet: Hex; salt: bigint; prompt: boolean; live: boolean };

/**
 * Opens each box's sealed payload and checks it really is that box. One that opens but does not match is set aside for
 * good; one that will not open (a wrong BOX_PRIVATE_KEY, say) is only skipped, so a key mistake never kills every link.
 * A box is served (its pay page shown, its money swept) only while its wallet has a live Nest rule, which carries the
 * signed not-a-US-person statement. Notes already in the pool are paid out regardless: that money is the wallet's.
 */
async function openBoxes(): Promise<Map<string, Opened>> {
  const rows = db.prepare("SELECT box, box_hash, payload FROM boxes WHERE bad = 0").all() as { box: Hex; box_hash: string; payload: string }[];
  const out = new Map<string, Opened>();
  if (!boxKey || !POOL) return out;
  const codeHash = await publicClient.readContract({ address: POOL, abi: poolAbi, functionName: "boxCodeHash" });
  // Live: a permission that is neither revoked nor past its end.
  const nowS = Date.now() / 1000;
  const live = new Set((db.prepare("SELECT account, permission FROM permissions WHERE revoked_at IS NULL").all() as { account: string; permission: string }[])
    .filter((r) => { try { return Number(JSON.parse(r.permission).end) > nowS; } catch { return false; } }).map((r) => r.account.toLowerCase()));
  for (const r of rows) {
    let p;
    try { p = openPayload(boxKey, r.payload); } catch {
      db.prepare("UPDATE boxes SET ok = 0 WHERE box = ?").run(r.box); // no pay page for a box this worker cannot serve
      log(`a box could not be opened with this BOX_PRIVATE_KEY; skipped`);
      continue;
    }
    try {
      const o: Opened = { box: r.box, boxHash: BigInt(r.box_hash), wallet: p.w as Hex, salt: BigInt(p.s), prompt: p.p === 1, live: live.has(String(p.w).toLowerCase()) };
      if (o.salt >= FIELD || boxHashOf(o.wallet, o.salt) !== o.boxHash || boxAddress(POOL, o.boxHash, codeHash).toLowerCase() !== r.box.toLowerCase()) throw new Error("does not match its box");
      // ok holds when this was last confirmed (ms), so the pay page lapses on its own if the worker stops.
      db.prepare("UPDATE boxes SET ok = ? WHERE box = ?").run(o.live ? Date.now() : 0, r.box);
      out.set(o.boxHash.toString(), o);
    } catch (e) {
      db.prepare("UPDATE boxes SET bad = 1, ok = 0 WHERE box = ?").run(r.box);
      log(`box ${r.box} set aside: ${(e as Error).message}`);
    }
  }
  return out;
}

/** Copies every Deposit since the last look, in order, checks there is no gap, and that our tree's root is the pool's. */
async function syncLeaves() {
  const cursor = BigInt((db.prepare("SELECT value FROM state WHERE key = 'pool_block'").get() as { value: string } | undefined)?.value ?? String(FROM_BLOCK - 1n));
  const safe = (await publicClient.getBlock({ blockTag: "safe" })).number; // only what Base will not reorder
  const insert = db.prepare("INSERT OR IGNORE INTO leaves (idx, box_hash, amount, leaf, block) VALUES (?, ?, ?, ?, ?)");
  for (let from = cursor + 1n; from <= safe; from += SCAN_CHUNK) {
    const to = from + SCAN_CHUNK - 1n < safe ? from + SCAN_CHUNK - 1n : safe;
    const logs = await publicClient.getContractEvents({ address: POOL!, abi: poolAbi, eventName: "Deposit", fromBlock: from, toBlock: to });
    for (const l of logs) insert.run(Number(l.args.index), toHex(l.args.boxHash!), Number(l.args.amount), toHex(l.args.leaf!), Number(l.blockNumber));
    db.prepare("INSERT INTO state (key, value) VALUES ('pool_block', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(to));
  }
  const leaves = (db.prepare("SELECT idx, leaf FROM leaves ORDER BY idx").all() as { idx: number; leaf: string }[]);
  leaves.forEach((l, i) => { if (l.idx !== i) throw new Error(`leaf ${i} is missing; the scan must start from the pool's deployment block`); });
  const tree = treeOf(leaves.map((l) => BigInt(l.leaf)));
  const onChain = await publicClient.readContract({ address: POOL!, abi: poolAbi, functionName: "root", blockNumber: safe });
  if (tree.root !== onChain) throw new Error("our tree does not match the pool's; nothing is paid until it does");
  return tree;
}

const toHex = (x: bigint) => `0x${x.toString(16)}`;

/** What PrivatePool.sweep will take: a box of $5 or more, or under that, at least a cent paid in since its leftover. */
async function sweepable(boxHash: bigint, waiting: bigint) {
  if (waiting >= 5_000_000n) return true;
  const left = await publicClient.readContract({ address: POOL!, abi: poolAbi, functionName: "leftover", args: [boxHash] });
  return waiting - left >= 10_000n;
}

/** When a note may be paid out: the next shared daily slot, held back 0-6 more days at random, or now if the box asked. */
function dueAt(prompt: boolean, now: number) {
  if (prompt) return now;
  const slot = new Date(now);
  slot.setUTCHours(SLOT_HOUR, 0, 0, 0);
  if (slot.getTime() <= now) slot.setUTCDate(slot.getUTCDate() + 1);
  return slot.getTime() + Math.floor(Math.random() * HOLD_DAYS) * 86_400_000;
}

/** Sends one transaction and waits for it. A payout's hash is never logged: on chain it names the wallet. */
async function send(what: string, call: Parameters<NonNullable<typeof wallet>["writeContract"]>[0], logHash = true) {
  if (!wallet) { log(`[dry run] would ${what}`); return undefined; }
  const hash = await wallet.writeContract({ ...call, dataSuffix: builderSuffix() } as typeof call); // Nest's builder code, like every transaction it sends
  const r = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
  log(`${what}: ${r.status}${logHash ? ` ${hash}` : ""}`);
  return r.status === "success" ? hash : undefined;
}

async function tick() {
  if (!POOL) return log("NEXT_PUBLIC_PRIVATE_POOL is not set; nothing to do");
  const boxes = await openBoxes();
  const tree = await syncLeaves();
  const now = Date.now();
  // The app's sign that private links work: written only by a worker that can open boxes and pay notes (not a dry run).
  if (wallet && boxKey) db.prepare("INSERT INTO state (key, value) VALUES ('payout_tick', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(now));

  // Our notes get a payout time when first seen.
  for (const l of db.prepare("SELECT idx, box_hash FROM leaves WHERE due_at IS NULL AND paid_tx IS NULL").all() as { idx: number; box_hash: string }[]) {
    const o = boxes.get(BigInt(l.box_hash).toString());
    if (o) db.prepare("UPDATE leaves SET due_at = ? WHERE idx = ?").run(dueAt(o.prompt, now), l.idx);
  }

  // A payout is final once Base's safe block shows its note spent. One that a reorder removed is paid again.
  const spentAt = (o: Opened, idx: number, blockTag: "safe" | "latest") => publicClient.readContract({ address: POOL!, abi: poolAbi, functionName: "spent", args: [nullifierOf(o.salt, idx)], blockTag });
  for (const l of db.prepare("SELECT idx, box_hash FROM leaves WHERE paid_tx IS NOT NULL AND final = 0").all() as { idx: number; box_hash: string }[]) {
    const o = boxes.get(BigInt(l.box_hash).toString());
    if (!o) continue;
    if (await spentAt(o, l.idx, "safe")) db.prepare("UPDATE leaves SET final = 1 WHERE idx = ?").run(l.idx);
    else if (!(await spentAt(o, l.idx, "latest"))) db.prepare("UPDATE leaves SET paid_tx = NULL WHERE idx = ?").run(l.idx);
  }

  // One transaction at a time: a due note first (picked at random among those due, so payouts do not follow deposit
  // order), else a box with money waiting.
  const dueNow = (db.prepare("SELECT idx, box_hash, amount FROM leaves WHERE paid_tx IS NULL AND due_at IS NOT NULL AND due_at <= ?").all(now) as { idx: number; box_hash: string; amount: number }[])
    .filter((l) => boxes.has(BigInt(l.box_hash).toString()));
  const due = dueNow[Math.floor(Math.random() * dueNow.length)];
  if (due) {
    const o = boxes.get(BigInt(due.box_hash).toString())!;
    if (await spentAt(o, due.idx, "latest")) {
      db.prepare("UPDATE leaves SET paid_tx = 'spent' WHERE idx = ?").run(due.idx); // paid already (an earlier run, or recovery)
      return;
    }
    let hash: Hex | undefined;
    try {
      const p = await proveNote(ZK_DIR, { root: tree.root, wallet: o.wallet, salt: o.salt, index: due.idx, amount: due.amount, path: tree.pathOf(due.idx) });
      hash = await send(`pay a $${due.amount / 1e6} note`, { address: POOL, abi: poolAbi, functionName: "withdraw", args: [p.proof as never, tree.root, p.nullifierHash, o.wallet, BigInt(due.amount)] }, false);
    } catch {
      log(`a $${due.amount / 1e6} note could not be paid; it is tried again in an hour`); // the error itself can name the wallet
    }
    // Only a marker is kept, never the transaction: that names the wallet, and beside the note it would link the two.
    if (hash) db.prepare("UPDATE leaves SET paid_tx = 'sent' WHERE idx = ?").run(due.idx);
    else if (wallet) db.prepare("UPDATE leaves SET due_at = ? WHERE idx = ?").run(now + 3_600_000, due.idx); // tried again in an hour; the others go first
    return;
  }
  const [held, ceiling] = await Promise.all([publicClient.readContract({ address: POOL, abi: poolAbi, functionName: "held" }), publicClient.readContract({ address: POOL, abi: poolAbi, functionName: "ceiling" })]);
  if (ceiling - held < 10_000n) return; // less room than the smallest note (a cent)
  for (const o of boxes.values()) {
    if (!o.live) continue; // its wallet has no live rule: its money waits in the box (the wallet can still recover it)
    const deferred = db.prepare("SELECT value FROM state WHERE key = ?").get(`sweep_after_${o.box}`) as { value: string } | undefined;
    if (deferred && Number(deferred.value) > now) continue; // a box whose sweep keeps failing waits, so it cannot hold up the rest
    const waiting = await publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [o.box] });
    if (!(await sweepable(o.boxHash, waiting))) continue;
    let swept: Hex | undefined;
    try { swept = await send(`sweep a box ($${Number(waiting) / 1e6} waiting)`, { address: POOL, abi: poolAbi, functionName: "sweep", args: [o.boxHash] }); } catch { log("a box could not be swept; it is tried again in an hour"); }
    if (!swept && wallet) db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`sweep_after_${o.box}`, String(now + 3_600_000));
    return;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  log(`payout worker for pool ${POOL ?? "(not set)"}${wallet ? ` as ${account!.address}` : " (dry run: no PAYOUT_KEY)"}${boxKey ? "" : "; BOX_PRIVATE_KEY missing, no box can be opened"}`);
  const once = process.argv.includes("--once");
  for (;;) {
    try { await tick(); } catch (e) { log("tick failed:", (e as Error).message); }
    if (once) break;
    await new Promise((r) => setTimeout(r, TICK_MS));
  }
  process.exit(0);
}
