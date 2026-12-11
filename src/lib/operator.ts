// The core loop: every USDC payment that lands in a Nest account is split by the account's rule and the invest share
// is bought through the router, back into the same account. Runs as its own process: `node src/lib/operator.ts`.
// Without OPERATOR_KEY it plans and simulates only: nothing is signed or sent.
import { concat, createWalletClient, decodeErrorResult, decodeEventLog, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, http, keccak256, parseAbi, parseEther, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { AGENTS, AGENTS_FROM, agentsAbi, BASESCAN, builderSuffix, WIRING, erc20Abi, memoFor, POOL, publicClient, reasonFor, REBALANCER, rebalancerAbi, ROUTER, routerAbi, RPC, SELLER, sellerAbi, SPM, spmAbi, USDC } from "./chain.ts";
import { getDb, stopSelling, weekSpend } from "./db.ts";
import { POOLS } from "./pools.ts";
import { holdingsOf } from "./holdings.ts";
import { planInvestment, WEIGHT_DEFAULT, type Leg } from "./rules.ts";
import { STOCKS } from "./stocks.ts";
import { planSale } from "../../skills/nest/scripts/lib/engine.mjs";

const TICK_MS = Number(process.env.TICK_MS ?? 15_000);
const SCAN_CHUNK = 1_000n; // blocks per getLogs call
const SCAN_ADDRESSES = 200; // accounts named in one getLogs call
const NOT_MINED_AFTER_MS = Number(process.env.NOT_MINED_AFTER_MS ?? 30 * 60_000); // after this, a transaction still sitting in the mempool has its nonce taken
const SCAN_BEHIND = process.env.SCAN_BEHIND ?? "3"; // blocks the scan stays behind the tip (Base makes a block every 0.2 s, so 3 is under a second), or "safe" for Base's safe block (a minute or two behind)
const REVOKES_A_DAY = 300; // the most on-chain revokes the operator pays for in one day
const SENDS_A_DAY = 2_000; // the most approvals and buys it pays for in one day
const MIN_BUY_BALANCE = parseEther(process.env.OPERATOR_MIN_ETH ?? "0.0002"); // below this it stops buying and keeps the rest for revokes
const FEE_CEILING = 2_000_000_000n; // 2 gwei: what the empty transaction bids per gas when it takes a stuck nonce (about a hundred times Base's usual fee)

type Permission = { account: Hex; spender: Hex; token: Hex; allowance: string; period: number; start: number; end: number; salt: string; extraData: Hex };
type Active = { address: Hex; keep_bps: number; stocks: string; weights: string | null; weekly_cap: number; settled: number; permission: string; signature: Hex; hash: string; approved_tx: string | null; created_block: number | null; watched: number };
type Investment = { memo: Hex; account: Hex; usdc_in: number; legs: string; status: string; tx_hash: Hex | null; deposit_tx: Hex; updated_at: number; permission: string | null; raw_tx: Hex | null; nonce: number | null; attempts: number };

const db = getDb();
const key = process.env.OPERATOR_KEY as Hex | undefined;
const operator = key ? privateKeyToAccount(key) : undefined;
const wallet = operator ? createWalletClient({ account: operator, chain: base, transport: http(RPC) }) : undefined;
const operatorAddress = (operator?.address ?? process.env.OPERATOR_ADDRESS) as Hex | undefined;

const state = (k: string) => (db.prepare("SELECT value FROM state WHERE key = ?").get(k) as { value: string } | undefined)?.value;
const setState = (k: string, v: string) => db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(k, v);
const asStruct = (p: Permission) => ({ ...p, allowance: BigInt(p.allowance), salt: BigInt(p.salt) });

/** Accounts with a rule and a live (latest, not revoked) permission. */
function activeAccounts(): Active[] {
  return db.prepare(`
    SELECT a.address, r.keep_bps, r.stocks, r.weights, r.weekly_cap, r.settled, p.permission, p.signature, p.hash, p.approved_tx, p.created_block, p.watched
    FROM accounts a JOIN rules r ON r.account = a.address
    JOIN permissions p ON p.hash = (SELECT hash FROM permissions WHERE account = a.address AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1)
  `).all() as Active[];
}

/**
 * 1. Record every USDC transfer into an active account. Not a payment: money our own contracts send back, and a
 * transfer from the account to itself (it adds nothing). A transfer that landed before the account's current rule is
 * recorded too, and plan() closes it with that reason, so it shows in the account's history instead of vanishing.
 * The scan stays a few blocks behind the tip (SCAN_BEHIND, or Base's "safe" block), so a payment is recorded only
 * once Base is very unlikely to reorder it.
 */
async function scan(accounts: Active[]) {
  const ignore = new Set([ROUTER, SPM, REBALANCER, AGENTS, SELLER, ...Object.values(POOLS).map((p) => p.pool)].filter(Boolean).map((a) => a!.toLowerCase()));
  // SELLER: a sale's proceeds are the user's own money coming back, never pay to invest.
  // ponytail: Aerodrome routers and the Earn vault (the user's own swaps and withdrawals) are not ignored yet; add them when Earn ships.
  const insert = db.prepare("INSERT OR IGNORE INTO deposits (tx_hash, log_index, account, from_address, amount, block_number, at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const record = async (to: Hex[], first: bigint, last: bigint, advance: boolean) => {
    for (let from = first; from <= last; from += SCAN_CHUNK) {
      const end = from + SCAN_CHUNK - 1n < last ? from + SCAN_CHUNK - 1n : last;
      // Asked for in batches of addresses: one request naming every account would outgrow what the node accepts as
      // sign-ups grow. The cursor moves on only after every batch for this stretch has answered.
      const logs = [];
      for (let i = 0; i < to.length; i += SCAN_ADDRESSES) logs.push(...(await publicClient.getLogs({ address: USDC, event: erc20Abi[1], args: { to: to.slice(i, i + SCAN_ADDRESSES) }, fromBlock: from, toBlock: end })));
      for (const l of logs) {
        const sender = l.args.from!.toLowerCase(), account = l.args.to!.toLowerCase();
        if (sender === account || ignore.has(sender)) continue;
        // A payment is keyed by where it sits among the USDC transfers of its own transaction, not by its place in
        // the block. If Base reorders a block the transaction keeps its own order, so the same payment can never
        // be recorded, and so bought, a second time. (The log_index column holds this position.)
        const receipt = await publicClient.getTransactionReceipt({ hash: l.transactionHash });
        const position = receipt.logs.filter((x) => x.address.toLowerCase() === USDC.toLowerCase() && x.topics[0] === l.topics[0]).findIndex((x) => x.logIndex === l.logIndex);
        if (position < 0) throw new Error("Base reordered a block during the scan; this stretch is scanned again next tick");
        insert.run(l.transactionHash, position, account, sender, Number(l.args.value), Number(l.blockNumber), Date.now());
      }
      if (advance) setState("last_block", String(end));
    }
  };
  const latest = SCAN_BEHIND === "safe" ? (await publicClient.getBlock({ blockTag: "safe" })).number : (await publicClient.getBlockNumber()) - BigInt(SCAN_BEHIND);
  if (state("last_block") === undefined) setState("last_block", String(latest - 1n)); // saved first: a stop after this never loses where the scan began
  const cursor = BigInt(state("last_block")!);
  // A permission saved while an earlier tick was already scanning: catch up on what landed for it since it was saved,
  // so money paid seconds after turning a rule on is not missed.
  for (const a of accounts.filter((x) => !x.watched)) {
    if (a.created_block !== null && BigInt(a.created_block) < cursor) await record([a.address], BigInt(a.created_block) + 1n, cursor, false);
    db.prepare("UPDATE permissions SET watched = 1 WHERE hash = ?").run(a.hash);
  }
  if (accounts.length) await record(accounts.map((a) => a.address), cursor + 1n, latest, true);
  if (latest > cursor) setState("last_block", String(latest)); // also when nobody is active: keep up, so old transfers are never picked up later
}

const update = (memo: Hex, fields: Record<string, unknown>, table: "investments" | "rebalances" = "investments") => {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE memo = ?`).run(...(keys.map((k) => fields[k]) as never[]), Date.now(), memo);
};
const isLive = (hash: string | null) => !!db.prepare("SELECT 1 FROM permissions WHERE hash = ? AND revoked_at IS NULL").get(hash);

// ---- One transaction at a time. The operator has one key and so one line of nonces: nothing new goes out while a buy
// is sent and not settled, or while Base's mempool still holds something of ours. What became of a transaction is never
// worked out from the transaction itself. It is read from the chain's own state: is the permission approved, is it
// revoked, was this payment invested. So losing track of a transaction can cost a fee; it cannot give a wrong answer.
// ponytail: one transaction per tick (about four a minute). Give each kind of job its own key if that is ever too slow.
const nonceAt = (blockTag: "latest" | "pending") => publicClient.getTransactionCount({ address: operator!.address, blockTag });
// Buys and rebalances sent and not yet settled.
const sentBuys = () => (db.prepare("SELECT (SELECT COUNT(*) FROM investments WHERE status = 'sent') + (SELECT COUNT(*) FROM rebalances WHERE status = 'sent') + (SELECT COUNT(*) FROM sales WHERE status = 'sent') AS n").get() as { n: number }).n;
const onItsWay = async () => (await nonceAt("pending")) > (await nonceAt("latest")); // Base's mempool holds something of ours
/** Counts one more of something today; false once the day's allowance is used. Every transaction is paid by the operator. */
function withinToday(what: string, most: number) {
  const k = `${what}:${new Date().toISOString().slice(0, 10)}`, n = Number(state(k) ?? 0);
  if (n >= most) return false;
  setState(k, String(n + 1));
  return true;
}

/**
 * Sign locally, hand the hash, the signed bytes and the nonce to `record`, then broadcast. `record` may throw to stop
 * the broadcast. The nonce is the next one Base has confirmed, never a guess from the mempool: callers only send when
 * nothing of ours is on its way. `fees` is set only to outbid a transaction of our own that is stuck.
 */
async function send(to: Hex, data: Hex, record: (hash: Hex, raw: Hex, nonce: number) => void, fees?: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }): Promise<Hex> {
  const request = await wallet!.prepareTransactionRequest({ to, data, chain: wallet!.chain, nonce: await nonceAt("latest"), ...fees });
  // Aerodrome's swap hook reverts ('IG') unless more than its record-call gas (250k on Base, 8 Dec) is left when it logs
  // the swap, and the node's estimate leaves too little of it: three $0.0125 buys failed so. Only gas used is paid.
  if (data !== "0x") request.gas += 500_000n;
  const raw = await wallet!.signTransaction(request);
  const hash = keccak256(raw);
  record(hash, raw, request.nonce);
  await publicClient.sendRawTransaction({ serializedTransaction: raw });
  return hash;
}

/**
 * 2. Settle the buys already sent, by what Base says about the payment, not about the transaction. The router records
 * each payment it has invested. Read at one block: invested means confirmed; not invested and the nonce it was signed
 * with already spent means that transaction can never invest it. Anything else is still on its way.
 */
async function settle() {
  const rows = db.prepare("SELECT * FROM investments WHERE status = 'sent' ORDER BY created_at").all() as Investment[];
  if (!rows.length || !ROUTER || !operatorAddress) return;
  for (const inv of rows) try {
    const blockNumber = await publicClient.getBlockNumber(); // one block for both reads, so they describe the same moment
    const [invested, used] = await Promise.all([
      publicClient.readContract({ address: ROUTER, abi: routerAbi, functionName: "invested", args: [inv.memo], blockNumber }),
      publicClient.getTransactionCount({ address: operatorAddress, blockNumber }),
    ]);
    if (invested) {
      const receipt = await publicClient.getTransactionReceipt({ hash: inv.tx_hash! }).catch((e) => { if (e?.name === "TransactionReceiptNotFoundError") return null; throw e; });
      if (!receipt) continue; // Base says it is invested; the receipt that lists what was bought will follow
      const mined = Number((await publicClient.getBlock({ blockNumber: receipt.blockNumber })).timestamp) * 1000; // Base's time, which the 7-day limit is counted in
      update(inv.memo, { status: "confirmed", delivered: delivered(receipt.logs), mined_at: mined, raw_tx: null, reason: null });
    } else if (inv.nonce !== null && used > inv.nonce) {
      // Its nonce is spent and the payment is not invested: that transaction reverted or was displaced, and can never
      // invest it. The router invests a payment at most once, so trying again is safe. After three tries it stays as USDC.
      if (isLive(inv.permission) && inv.attempts < 2) update(inv.memo, { status: "pending", tx_hash: null, raw_tx: null, nonce: null, attempts: inv.attempts + 1 });
      else update(inv.memo, { status: "failed", reason: "The buy did not go through. Kept as USDC.", raw_tx: null });
    } else if (wallet && inv.raw_tx && isLive(inv.permission)) {
      // Still on its way, or never reached Base (we stopped before the broadcast). Send the very same signed bytes
      // again: one hash, one nonce.
      await publicClient.sendRawTransaction({ serializedTransaction: inv.raw_tx }).catch(() => {}); // "already known" is the normal answer
      // If the node keeps refusing those bytes (their fee no longer covers Base's), nothing is in the mempool for
      // unstick() to see. After half an hour its nonce is taken here instead, and the payment is tried afresh.
      if (Date.now() - inv.updated_at > NOT_MINED_AFTER_MS && !(await onItsWay())) await send(operator!.address, "0x", () => {});
    } else if (wallet && !isLive(inv.permission) && !(await onItsWay())) {
      // Its rule was turned off and it never reached Base. It must not go out now, and it must not sit here blocking
      // everything behind it: an empty transaction takes its nonce, and the next tick closes it.
      await send(operator!.address, "0x", () => {});
    }
  } catch (e) {
    console.error(new Date().toISOString(), `settle ${inv.memo}:`, e instanceof Error ? e.message : e);
  }
}

/**
 * Something of ours has sat in Base's mempool for half an hour: take its nonce with an empty transaction that pays up
 * to the fee ceiling, so the line moves again. What the stuck transaction was for is then settled like anything else,
 * from the chain's state.
 */
async function unstick() {
  if (!wallet) return;
  if (!(await onItsWay())) return void db.prepare("DELETE FROM state WHERE key = 'waiting_since'").run();
  const since = Number(state("waiting_since") ?? 0);
  if (!since) return setState("waiting_since", String(Date.now()));
  if (Date.now() - since < NOT_MINED_AFTER_MS) return;
  await send(operator!.address, "0x", () => {}, { maxFeePerGas: FEE_CEILING, maxPriorityFeePerGas: FEE_CEILING });
  console.error(new Date().toISOString(), "a transaction sat unmined for 30 minutes; its nonce was taken by an empty one");
}

/**
 * 3. Cancel on chain every permission that was turned off or replaced, so no old permission stays usable and the user
 * pays nothing. The call goes to the router the permission itself names as spender (checked to be Nest's when it was
 * saved). It is done when Base says the permission is revoked, however that came about. Runs before any buy, one a
 * tick, within a daily budget: every revoke is paid by the operator. Permissions Nest actually used go first.
 */
async function revokes() {
  // Rules' USDC permissions and sell limits alike: each names its own spender (the router or the rebalancer), and both take revoke(permission).
  const rows = db.prepare(`SELECT * FROM (SELECT 'permissions' AS t, hash, permission, approved_tx, revoked_at FROM permissions WHERE revoked_at IS NOT NULL AND revoke_tx IS NULL
    UNION ALL SELECT 'sell_limits', hash, permission, approved_tx, revoked_at FROM sell_limits WHERE revoked_at IS NOT NULL AND revoke_tx IS NULL)
    ORDER BY (approved_tx IS NOT NULL) DESC, revoked_at`).all() as { t: "permissions" | "sell_limits"; hash: string; permission: string }[];
  let sending = false; // set once a revoke is signed and about to be broadcast: nothing else goes out this tick
  for (const r of rows) try {
    const permission = asStruct(JSON.parse(r.permission));
    const revoked = (blockTag: "latest" | "safe") => publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "isRevoked", args: [permission], blockTag });
    // Recorded as done only once Base's safe block shows it, so a revoke that a reorder of the chain removes is sent again.
    if (await revoked("safe")) {
      db.prepare(`UPDATE ${r.t} SET revoke_tx = ? WHERE hash = ?`).run(state(`revoke:${r.hash}`) ?? "revoked-by-user", r.hash); // ours if we sent one, else the user's own
      continue;
    }
    if (await revoked("latest")) continue; // revoked at the tip: nothing to send, and it is recorded once it is safe
    if (!wallet) { console.log(`[dry run] would revoke permission ${r.hash} for ${permission.account}`); continue; }
    // One transaction at a time: a buy that is sent and not settled, or anything of ours in the mempool, goes first.
    // settle() always moves such a buy on (sends it again, or takes its nonce), so this never waits forever.
    if (sentBuys() > 0 || (await onItsWay())) break;
    if (!withinToday("revokes", REVOKES_A_DAY)) { console.error(`revoke budget for today is used up; ${rows.length} permissions wait (Nest has already stopped using them)`); break; }
    await send(AGENTS ?? permission.spender, concat([encodeFunctionData({ abi: routerAbi, functionName: "revoke", args: [permission] }), builderSuffix()]), (hash) => { sending = true; setState(`revoke:${r.hash}`, hash); });
    break; // one transaction a tick; the next tick reads from Base whether it is revoked
  } catch (e) {
    console.error(new Date().toISOString(), `revoke ${r.hash}:`, e instanceof Error ? e.message : e);
    if (sending) break; // signed and handed to Base: it may have got there, so nothing more this tick
    // Otherwise this one could not even be prepared (Base refused it, or did not answer): the ones behind it still go.
  }
}

/**
 * 4. Plan each new deposit by its rule. The row exists before anything is sent, under UNIQUE (deposit_tx, deposit_log),
 * and carries the permission it was planned under: it is never sent under another.
 */
async function plan(byAccount: Map<string, Active>) {
  const fresh = db.prepare(`
    SELECT d.tx_hash, d.log_index, d.account, d.amount, d.block_number, d.from_address FROM deposits d
    LEFT JOIN investments i ON i.deposit_tx = d.tx_hash AND i.deposit_log = d.log_index WHERE i.memo IS NULL ORDER BY d.block_number, d.log_index
  `).all() as { tx_hash: Hex; log_index: number; account: string; amount: number; block_number: number; from_address: string }[];
  if (!fresh.length) return;
  const chainNow = Number((await publicClient.getBlock()).timestamp) * 1000; // the seven days are counted in Base's time, not this machine's clock
  let safeBlock: number | undefined; // read once, and only if some account asked to wait for it
  for (const d of fresh) try {
    const a = byAccount.get(d.account);
    if (!a) continue; // the account turned its rule off since this landed; it stays as USDC
    // Written only if this permission is still the live one. If the rule was replaced a moment ago, nothing is written
    // and the next tick plans this payment under the new rule.
    const add = (invest: number, legs: Leg[], reason: string | null) => {
      const now = Date.now();
      db.prepare(`INSERT OR IGNORE INTO investments (memo, deposit_tx, deposit_log, account, usdc_in, legs, status, reason, permission, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM permissions WHERE hash = ? AND revoked_at IS NULL)`)
        .run(memoFor(d.tx_hash, d.log_index), d.tx_hash, d.log_index, d.account, invest, JSON.stringify(legs), legs.length ? "pending" : "skipped", reason, a.hash, now, now, a.hash);
    };
    // A payment recorded under an earlier rule is not the new rule's to invest.
    if (d.block_number <= (a.created_block ?? 0)) { add(0, [], "This landed before your current rule was turned on. Kept as USDC."); continue; }
    const permission = asStruct(JSON.parse(a.permission));
    if (Date.now() / 1000 >= permission.end) { add(0, [], "Your permission has run out. Sign your rule again to keep investing."); continue; }
    // One payment per account at a time. While an earlier one is planned or in flight, this one waits: it is then
    // planned against what that buy really did (or did not do), never against a reservation that might not happen.
    if (db.prepare("SELECT 1 FROM investments WHERE account = ? AND status IN ('pending', 'sent')").get(d.account)) continue;
    if (a.settled || d.from_address === POOL?.toLowerCase()) {
      // This account chose to wait, or the money is a payout from the private pool (always waits, so a reorder can never
      // leave a stale plan for a note that is then paid again in another transaction): it is planned only once Base's
      // safe block holds it. Until then it waits.
      safeBlock ??= Number((await publicClient.getBlock({ blockTag: "safe" })).number);
      if (d.block_number > safeBlock) continue;
      // Then it is read again from the settled chain: the same transfer, at the same place in its transaction, in
      // the same block. (Asking for the block's transfers, not for the transaction: a node answers "no such
      // transaction" in ways that cannot be told from a fault.)
      const at = BigInt(d.block_number);
      const log = (await publicClient.getLogs({ address: USDC, event: erc20Abi[1], fromBlock: at, toBlock: at })).filter((x) => x.transactionHash === d.tx_hash)[d.log_index];
      if (!log || log.args.to!.toLowerCase() !== d.account || Number(log.args.value) !== d.amount) {
        // Base reordered it out of that block. This record is dropped and the scan goes back over the blocks since,
        // so a payment that landed again is recorded where it is now, and waits for the safe block again.
        db.prepare("DELETE FROM deposits WHERE tx_hash = ? AND log_index = ?").run(d.tx_hash, d.log_index);
        if (BigInt(state("last_block") ?? "0") >= at) setState("last_block", String(at - 1n));
        console.error(new Date().toISOString(), `payment ${d.tx_hash} is no longer in block ${d.block_number}; scanning again from there`);
        continue;
      }
    }
    // The weekly limit means at most this much in any seven days, across every permission the account has had, counted
    // from the buys Base has mined. Base's own count for this permission's period is the other bound; the larger holds.
    const spent = Math.max(Number((await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "getCurrentPeriod", args: [permission] })).spend), weekSpend(d.account, chainNow));
    const rotation = (db.prepare("SELECT COUNT(*) AS n FROM investments WHERE account = ? AND status = 'confirmed'").get(d.account) as { n: number }).n;
    const stocks: string[] = JSON.parse(a.stocks);
    const held: Record<string, number> = {}; // what the account already holds of each pick: new money goes to what is furthest below target
    for (const h of await holdingsOf(d.account as Hex, stocks)) held[h.ticker] = Math.round((h.now ?? 0) * 1e6);
    // The weekly limit has no ceiling, so the wallet itself is checked: never plan to spend USDC it does not hold now.
    const balance = Number(await publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [d.account as Hex] }));
    const p = planInvestment(d.amount, { keepBps: a.keep_bps, stocks, weights: a.weights ? JSON.parse(a.weights) : undefined, weeklyCap: a.weekly_cap }, spent, rotation, held, balance);
    add(p.legs.reduce((s, l) => s + l.usdcIn, 0), p.legs, p.skipped ?? null);
  } catch (e) {
    // One payment that cannot be planned (Base not answering, a bad row) waits for the next tick; the others go on.
    console.error(new Date().toISOString(), `plan ${d.tx_hash}:`, e instanceof Error ? e.message : e);
  }
}

/** Rehearse the exact calls on live Base state. Returns each leg's stock out, or the refusal reason. */
async function rehearse(calls: { to: Hex; data: Hex }[]): Promise<{ outs: bigint[] } | { reason: string; wiring: boolean }> {
  const [block] = (await publicClient.request({
    method: "eth_simulateV1" as never,
    params: [{ blockStateCalls: [{ calls: calls.map((c) => ({ from: operatorAddress, ...c, gas: toHex(8_000_000) })) }], validation: false }, "latest"] as never,
  })) as { calls: { status: Hex; returnData?: Hex; logs: { topics: Hex[]; data: Hex; address: Hex }[]; error?: { data?: Hex } }[] }[];
  const last = block.calls[block.calls.length - 1];
  const err = last.error?.data ?? last.returnData; // nodes differ on where they put the revert data
  if (last.status !== "0x1") return { reason: reasonFor(err), wiring: WIRING.has((err ?? "").slice(0, 10).toLowerCase()) };
  const outs = last.logs
    .filter((l) => l.address.toLowerCase() === ROUTER!.toLowerCase())
    .map((l) => { try { return decodeEventLog({ abi: routerAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] }); } catch { return null; } })
    .filter((e) => e?.eventName === "Invested")
    .map((e) => (e!.args as { stockOut: bigint }).stockOut);
  return { outs };
}

/** 5. Buy what was planned: approve the permission once, rehearse, then invest with the builder code appended. One transaction a tick. */
async function execute(byAccount: Map<string, Active>) {
  const rows = db.prepare("SELECT * FROM investments WHERE status = 'pending' ORDER BY created_at").all() as Investment[];
  if (!rows.length) return;
  if (wallet) {
    if (sentBuys() > 0 || (await onItsWay())) return; // one transaction at a time: wait for the last to settle
    // Below this the operator stops buying, so what is left of its ETH can still pay to cancel permissions.
    if ((await publicClient.getBalance({ address: operator!.address })) < MIN_BUY_BALANCE) { console.error(new Date().toISOString(), "the operator's ETH is at its floor: buys wait, revokes still go out"); return; }
  }
  let sending = false; // set once something is signed and about to be broadcast: nothing else goes out this tick
  for (const inv of rows) try {
    const a = byAccount.get(inv.account);
    if (!a) { update(inv.memo, { status: "skipped", reason: "Your rule was turned off before this was invested. Kept as USDC." }); continue; }
    // Planned under a rule that has since been replaced: drop the plan, and the next tick plans the payment under the live rule.
    if (inv.permission !== a.hash) { db.prepare("DELETE FROM investments WHERE memo = ? AND status = 'pending'").run(inv.memo); continue; }
    if (!ROUTER) continue;
    const permission = asStruct(JSON.parse(a.permission));
    const legs = (JSON.parse(inv.legs) as Leg[]).map((l) => ({ pool: POOLS[l.ticker].pool as Hex, usdcIn: BigInt(l.usdcIn), minOut: 1n }));
    const approved = await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "isApproved", args: [permission] });
    const approve = { to: SPM as Hex, data: concat([encodeFunctionData({ abi: spmAbi, functionName: "approveWithSignature", args: [permission, a.signature] }), builderSuffix()]) };
    const investData = (l: typeof legs) => concat([encodeFunctionData({ abi: routerAbi, functionName: "invest", args: [permission, l, inv.memo] }), builderSuffix()]);

    const trial = await rehearse([...(approved ? [] : [approve]), { to: AGENTS ?? ROUTER, data: investData(legs) }]);
    if ("reason" in trial && trial.wiring) { console.error(new Date().toISOString(), "the router does not take buys from this server key or path (switch-over or key rotation in progress?); payments wait"); break; }
    if ("reason" in trial) { update(inv.memo, { status: "skipped", reason: trial.reason }); continue; }
    if (trial.outs.length !== legs.length) throw new Error("the rehearsal did not return every leg");
    const safeLegs = legs.map((l, i) => ({ ...l, minOut: (trial.outs[i] * 99n) / 100n })); // the router's own Chainlink floor still applies
    if (!wallet) {
      console.log(`[dry run] would invest $${(inv.usdc_in / 1e6).toFixed(2)} for ${inv.account}: ${JSON.stringify(JSON.parse(inv.legs))}, minOut ${safeLegs.map((l) => l.minOut).join(", ")}`);
      continue;
    }
    if (!withinToday("sends", SENDS_A_DAY)) { console.error(new Date().toISOString(), "today's budget of buys and approvals is used up; payments wait"); break; }
    // Whichever goes out, it is recorded only if the permission is still the live one at that instant. A turn-off or
    // a new rule that landed while this was being rehearsed and signed wins, and nothing is broadcast.
    const stillLive = "EXISTS (SELECT 1 FROM permissions WHERE hash = ? AND revoked_at IS NULL)";
    if (!approved) {
      // The approval goes first, alone. Once Base shows the permission approved, a later tick sends the buy.
      await send(SPM, approve.data, (hash) => {
        sending = true;
        if (!db.prepare(`UPDATE permissions SET approved_tx = ? WHERE hash = ? AND ${stillLive}`).run(hash, a.hash, a.hash).changes) throw new Error("the rule was turned off or replaced first; nothing was broadcast");
      });
      break;
    }
    if (!a.approved_tx) db.prepare("UPDATE permissions SET approved_tx = 'approved-elsewhere' WHERE hash = ?").run(a.hash); // someone else submitted the user's signature
    const sent = await send(AGENTS ?? ROUTER, investData(safeLegs), (hash, raw, nonce) => {
      sending = true;
      const claimed = db.prepare(`UPDATE investments SET status = 'sent', tx_hash = ?, raw_tx = ?, nonce = ?, updated_at = ? WHERE memo = ? AND status = 'pending' AND ${stillLive}`).run(hash, raw, nonce, Date.now(), inv.memo, a.hash);
      if (!claimed.changes) throw new Error("the rule was turned off or replaced first; nothing was broadcast");
    });
    console.log(`invest sent for ${inv.account}: ${BASESCAN}/tx/${sent}`);
    break; // one buy at a time: the next goes out once this one is settled
  } catch (e) {
    console.error(new Date().toISOString(), `execute ${inv.memo}:`, e instanceof Error ? e.message : e);
    if (sending) break; // signed and handed to Base: it may have got there
    // Otherwise this buy could not be prepared this tick and waits for the next; the others go on.
  }
}

// ---- Rebalancing with sales, through NestRebalancer (off until NEXT_PUBLIC_REBALANCER is set). A user's sell limits let
// it sell some of a stock that is over target and buy their own mix with the proceeds, in one transaction. The
// contract checks the rest: fresh Chainlink prices for the whole mix, the sold stock over target and the bought ones
// under, nothing crossing its target, at least 99% reinvested, the account closer to its mix.
type Limit = { hash: string; account: Hex; ticker: string; permission: string; signature: Hex; approved_tx: string | null };
type Rebalance = { memo: Hex; account: Hex; ticker: string; units: number; buys: string; limit_hash: string; status: string; tx_hash: Hex | null; raw_tx: Hex | null; nonce: number | null; created_at: number; updated_at: number };
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)", "function decimals() view returns (uint8)"]);
const DAY_MS = 86_400_000, RECHECK_MS = Number(process.env.REBALANCE_RECHECK_MS ?? 3_600_000), FRESH_S = 6 * 3600, MIN_SALE = 0.01; // a cent: small wallets rebalance too (the operator pays the gas)
// Waiting, not refusing: these clear on their own (markets reopen, the owner unpauses). The week is not used.
const WAIT = new Set(["StaleFeed", "IsPaused", "PoolNotAllowed", "NoFeed", "NotOperator", "NotAllowed", "SameKey"]); // the last three: server wiring, not the rebalance
const limitLive = "EXISTS (SELECT 1 FROM sell_limits WHERE hash = ? AND revoked_at IS NULL AND signature IS NOT NULL)"; // a reservation the wallet has not signed is never used
const said: Record<string, string> = {
  ExceededSpendPermission: "This week's sell limit is used up. Nothing was sold.",
  UnauthorizedSpendPermission: "The sell limit is no longer active. Nothing was sold.",
  WrongSide: "Prices moved before it went out. Nothing was sold; Nest looks again tomorrow.",
  Overshot: "Prices moved before it went out. Nothing was sold; Nest looks again tomorrow.",
  NotCloser: "Prices moved before it went out. Nothing was sold; Nest looks again tomorrow.",
  Slippage: "A pool was too far from the Chainlink price. Nothing was sold.",
};

/**
 * One call, rehearsed on Base's latest state from the operator: fine (with what it returned), or the error by name.
 * A request Base did not answer throws: that is not a refusal.
 */
async function trialRun(data: Hex, to: Hex = AGENTS ?? REBALANCER!): Promise<{ ok: true; returned?: Hex } | { ok: false; error: string; args?: readonly unknown[] }> {
  const [block] = (await publicClient.request({
    method: "eth_simulateV1" as never,
    params: [{ blockStateCalls: [{ calls: [{ from: operatorAddress, to, data, gas: toHex(8_000_000) }] }], validation: false }, "latest"] as never,
  })) as { calls: { status: Hex; returnData?: Hex; error?: { data?: Hex } }[] }[];
  const c = block.calls[0];
  if (c.status === "0x1") return { ok: true, returned: c.returnData };
  try {
    const e = decodeErrorResult({ abi: [...rebalancerAbi, ...agentsAbi, ...sellerAbi], data: c.error?.data ?? c.returnData ?? "0x" });
    return { ok: false, error: e.errorName, args: e.args };
  } catch {
    return { ok: false, error: "an unnamed error" };
  }
}

/**
 * 6a. Settle the rebalances already sent, like buys: from what Base says at one block. done(memo) means it went
 * through; not done and its nonce spent means that transaction reverted, so nothing was sold.
 */
async function settleRebalances() {
  const rows = db.prepare("SELECT * FROM rebalances WHERE status = 'sent' ORDER BY created_at").all() as Rebalance[];
  if (!rows.length || !REBALANCER || !operatorAddress) return;
  for (const r of rows) try {
    const blockNumber = await publicClient.getBlockNumber();
    const [done, used] = await Promise.all([
      publicClient.readContract({ address: REBALANCER, abi: rebalancerAbi, functionName: "done", args: [r.memo], blockNumber }),
      publicClient.getTransactionCount({ address: operatorAddress, blockNumber }),
    ]);
    const live = !!db.prepare("SELECT 1 FROM sell_limits WHERE hash = ? AND revoked_at IS NULL AND signature IS NOT NULL").get(r.limit_hash);
    if (done) {
      const receipt = await publicClient.getTransactionReceipt({ hash: r.tx_hash! }).catch((e) => { if (e?.name === "TransactionReceiptNotFoundError") return null; throw e; });
      // Went through, and half an hour on our transaction still has no receipt: another transaction carried the same
      // memo. Done, without the amounts, rather than holding every later transaction behind it. (Sooner, the node
      // has simply not served the receipt yet, as with buys: wait.)
      if (!receipt && Date.now() - r.updated_at > NOT_MINED_AFTER_MS) { update(r.memo, { status: "done", raw_tx: null, reason: null }, "rebalances"); continue; }
      if (!receipt) continue;
      const mined = Number((await publicClient.getBlock({ blockNumber: receipt.blockNumber })).timestamp) * 1000;
      update(r.memo, { status: "done", ...rebalanced(receipt.logs), mined_at: mined, raw_tx: null, reason: null }, "rebalances");
    } else if (r.nonce !== null && used > r.nonce) {
      update(r.memo, { status: "failed", reason: "The rebalance did not go through. Nothing was sold.", raw_tx: null }, "rebalances");
    } else if (wallet && r.raw_tx && live) {
      await publicClient.sendRawTransaction({ serializedTransaction: r.raw_tx }).catch(() => {}); // the very same bytes: one hash, one nonce
      if (Date.now() - r.updated_at > NOT_MINED_AFTER_MS && !(await onItsWay())) await send(operator!.address, "0x", () => {});
    } else if (wallet && !live && !(await onItsWay())) {
      await send(operator!.address, "0x", () => {}); // the user stopped selling and it never reached Base: take its nonce
    }
  } catch (e) {
    console.error(new Date().toISOString(), `settle rebalance ${r.memo}:`, e instanceof Error ? e.message : e);
  }
}

/** What a rebalance sold for and what each buy brought, from the rebalancer's events. */
function rebalanced(logs: readonly { address: Hex; topics: readonly Hex[]; data: Hex }[]) {
  let proceeds = 0;
  const bought: { stock: Hex; usdcIn: string; stockOut: string }[] = [];
  for (const l of logs.filter((x) => x.address.toLowerCase() === REBALANCER?.toLowerCase())) try {
    const e = decodeEventLog({ abi: rebalancerAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
    if (e.eventName === "Rebalanced") proceeds = Number(e.args.proceeds);
    if (e.eventName === "Bought") bought.push({ stock: e.args.stock, usdcIn: String(e.args.usdcIn), stockOut: String(e.args.stockOut) });
  } catch { /* not ours */ }
  return { proceeds, delivered: JSON.stringify(bought) };
}

/**
 * 6b. Plan one rebalance for an account that is due: its rule is live, it has a live sell limit, none of its older
 * limits still waits for its revoke on chain (one mix at a time), nothing of it is on its way, and it was not
 * rebalanced this week (unless the user asked) nor refused today. Planned from fresh Chainlink prices only: with any
 * price older than 6 hours it waits. The row exists before anything is sent.
 */
async function planRebalance(byAccount: Map<string, Active>): Promise<Rebalance | undefined> {
  const now = Date.now();
  for (const { account } of db.prepare("SELECT DISTINCT account FROM sell_limits WHERE revoked_at IS NULL AND signature IS NOT NULL").all() as { account: Hex }[]) try {
    const a = byAccount.get(account);
    if (!a) continue;
    if (db.prepare("SELECT 1 FROM sell_limits WHERE account = ? AND revoked_at IS NOT NULL AND revoke_tx IS NULL").get(account)) continue;
    const asked = Number(state(`rebalance_now:${account}`) ?? 0), checked = Number(state(`rebalance_checked:${account}`) ?? 0);
    if (db.prepare(`SELECT 1 FROM rebalances WHERE account = ? AND (status IN ('pending', 'sent') OR (status IN ('failed', 'skipped') AND created_at > ?)
      OR (status = 'done' AND created_at > ? AND created_at > ?))`).get(account, now - DAY_MS, now - 7 * DAY_MS, asked)) continue;
    if (now - checked < RECHECK_MS && asked <= checked) continue;
    setState(`rebalance_checked:${account}`, String(now));

    const picked = JSON.parse(a.stocks) as string[], w = JSON.parse(a.weights ?? "{}") as Record<string, number>;
    const wsum = picked.reduce((s, t) => s + (w[t] ?? WEIGHT_DEFAULT), 0);
    const targets = Object.fromEntries(picked.map((t) => [t, (w[t] ?? WEIGHT_DEFAULT) / wsum]));
    const limits = db.prepare("SELECT * FROM sell_limits WHERE account = ? AND revoked_at IS NULL AND signature IS NOT NULL").all(account) as Limit[];
    const feedOf = (t: string) => STOCKS.find((x) => x.ticker === t)!.navFeed!;
    const [head, ...reads] = await Promise.all([
      publicClient.getBlock(),
      ...picked.flatMap((t) => [
        publicClient.readContract({ address: STOCKS.find((x) => x.ticker === t)!.token, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
        publicClient.readContract({ address: feedOf(t), abi: feedAbi, functionName: "latestRoundData" }),
        publicClient.readContract({ address: feedOf(t), abi: feedAbi, functionName: "decimals" }),
      ]),
    ]);
    const price: Record<string, number> = {}, values: Record<string, number> = {};
    for (const [i, t] of picked.entries()) {
      const [units, round, decimals] = reads.slice(3 * i, 3 * i + 3) as [bigint, readonly [bigint, bigint, bigint, bigint, bigint], number];
      if (!(round[1] > 0n) || Number(head.timestamp - round[3]) > FRESH_S || round[3] > head.timestamp) return void console.log(`rebalance ${account}: ${t}'s Chainlink price is not fresh; waiting`);
      price[t] = Number(round[1]) / 10 ** decimals;
      values[t] = (Number(units) / 1e8) * price[t];
    }
    // What each limit still allows this period, in dollars. A limit not yet approved has spent nothing.
    const room: Record<string, number> = {};
    for (const l of limits) {
      const p = asStruct(JSON.parse(l.permission));
      const spent = await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "getCurrentPeriod", args: [p] }).then((x) => x.spend).catch(() => p.allowance); // outside its dates: nothing left
      room[l.ticker] = (Number(p.allowance - spent) / 1e8) * (price[l.ticker] ?? 0);
    }
    const sale = planSale({ values, targets, room, minTrade: MIN_SALE });
    db.prepare("DELETE FROM state WHERE key = ?").run(`rebalance_now:${account}`);
    if (!sale) continue;
    const limit = limits.find((l) => l.ticker === sale.ticker)!;
    const r: Rebalance = {
      memo: keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [account, BigInt(now)])), account, ticker: sale.ticker,
      units: Math.floor((sale.usd / price[sale.ticker]) * 1e8), buys: JSON.stringify(sale.wants), limit_hash: limit.hash, status: "pending",
      tx_hash: null, raw_tx: null, nonce: null, created_at: now, updated_at: now,
    };
    db.prepare(`INSERT INTO rebalances (memo, account, ticker, units, buys, limit_hash, status, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, 'pending', ?, ? WHERE ${limitLive}`)
      .run(r.memo, account, r.ticker, r.units, r.buys, r.limit_hash, now, now, r.limit_hash);
    return r;
  } catch (e) {
    console.error(new Date().toISOString(), `plan rebalance ${account}:`, e instanceof Error ? e.message : e);
  }
}

/**
 * 6c. Send one rebalance: approve its sell limit first (alone), then learn what the sale brings by rehearsing it with
 * a one-cent buy (the contract refuses and names the proceeds), split 99.5% of that over the stocks under target,
 * rehearse the real one and send it with the builder code. One transaction a tick, after buys and revokes.
 */
async function rebalances(byAccount: Map<string, Active>) {
  if (!REBALANCER) return;
  if (wallet) {
    if (sentBuys() > 0 || (await onItsWay())) return;
    if ((await publicClient.getBalance({ address: operator!.address })) < MIN_BUY_BALANCE) return;
    if (db.prepare("SELECT 1 FROM investments WHERE status = 'pending'").get()) return; // payments first
  }
  // One that could not go out within a day is closed; nothing was sold.
  db.prepare("UPDATE rebalances SET status = 'skipped', reason = ?, updated_at = ? WHERE status = 'pending' AND created_at < ?").run("Nest could not send this within a day. Nothing was sold.", Date.now(), Date.now() - DAY_MS);
  // Plan whoever is due, then try the least recently tried: one that keeps failing for a passing reason doesn't hold up the others.
  await planRebalance(byAccount);
  const r = db.prepare("SELECT * FROM rebalances WHERE status = 'pending' ORDER BY updated_at LIMIT 1").get() as Rebalance | undefined;
  if (!r) return;
  let sending = false;
  try {
    const limit = db.prepare("SELECT * FROM sell_limits WHERE hash = ? AND revoked_at IS NULL AND signature IS NOT NULL").get(r.limit_hash) as Limit | undefined;
    if (!limit || !byAccount.get(r.account)) return void update(r.memo, { status: "skipped", reason: "Selling was stopped before this went out. Nothing was sold." }, "rebalances");
    const permission = asStruct(JSON.parse(limit.permission));
    if (!(await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "isApproved", args: [permission] }))) {
      // Revoked at Coinbase by the user: approving would quietly do nothing, every tick. Stop selling instead.
      if (await publicClient.readContract({ address: SPM, abi: spmAbi, functionName: "isRevoked", args: [permission] }))
        return void stopSelling(r.account, "You cancelled this sell limit in your wallet. Nothing was sold.");
      const approve = concat([encodeFunctionData({ abi: spmAbi, functionName: "approveWithSignature", args: [permission, limit.signature] }), builderSuffix()]);
      // Rehearsed first, before any of the day's budget is spent. A refusal or a false is final (say the wallet
      // dropped the key that signed it): selling stops and the user allows it again.
      const trial = await trialRun(approve, SPM);
      if (!trial.ok || !decodeFunctionResult({ abi: spmAbi, functionName: "approveWithSignature", data: trial.returned ?? "0x" }))
        return void stopSelling(r.account, "Your wallet's signature for this sell limit no longer checks out. Nothing was sold; allow selling again.");
      if (!wallet) return void console.log(`[dry run] would approve sell limit ${limit.hash} for ${r.account}`);
      if (!withinToday("sends", SENDS_A_DAY)) return;
      await send(SPM, approve, (hash) => {
        sending = true;
        if (!db.prepare("UPDATE sell_limits SET approved_tx = ? WHERE hash = ? AND revoked_at IS NULL").run(hash, limit.hash).changes) throw new Error("selling was stopped first; nothing was broadcast");
      });
      return; // a later tick rebalances, once Base shows the limit approved
    }
    if (!limit.approved_tx) db.prepare("UPDATE sell_limits SET approved_tx = 'approved-elsewhere' WHERE hash = ?").run(limit.hash);
    const wants = JSON.parse(r.buys) as { ticker: string; usd: number; usdcIn?: string }[];
    const data = (buys: { pool: Hex; usdcIn: bigint }[]) => concat([encodeFunctionData({ abi: rebalancerAbi, functionName: "rebalance", args: [permission, POOLS[r.ticker].pool, BigInt(r.units), buys, r.memo] }), builderSuffix()]);
    const refuse = (error: string) => WAIT.has(error)
      ? void db.prepare("DELETE FROM rebalances WHERE memo = ? AND status = 'pending'").run(r.memo) // waits: planned afresh on a later check
      : void update(r.memo, { status: "skipped", reason: said[error] ?? `Refused (${error}). Nothing was sold.` }, "rebalances");
    const probe = await trialRun(data([{ pool: POOLS[wants[0].ticker].pool, usdcIn: 10_000n }]));
    if (probe.ok || (probe.error !== "NotReinvested" && probe.error !== "OverSpend")) return refuse(probe.ok ? "NotReinvested" : probe.error); // a cent can't be 99% of a sale
    const total = ((probe.args![1] as bigint) * 995n) / 1000n, want = wants.reduce((s, x) => s + BigInt(Math.round(x.usd * 1e6)), 0n);
    let left = total;
    const buys = wants.map((x, i) => {
      const usdcIn = i === wants.length - 1 ? left : (total * BigInt(Math.round(x.usd * 1e6))) / want;
      left -= usdcIn;
      return { ticker: x.ticker, pool: POOLS[x.ticker].pool as Hex, usdcIn };
    }).filter((b) => b.usdcIn > 0n);
    const trial = await trialRun(data(buys));
    if (!trial.ok) return refuse(trial.error);
    if (!wallet) return void console.log(`[dry run] would rebalance ${r.account}: sell ${r.units / 1e8} ${r.ticker}c, buy ${buys.map((b) => `${b.ticker} $${Number(b.usdcIn) / 1e6}`).join(", ")}`);
    if (!withinToday("sends", SENDS_A_DAY)) return;
    const hash = await send(AGENTS ?? REBALANCER!, data(buys), (hash, raw, nonce) => {
      sending = true;
      const claimed = db.prepare(`UPDATE rebalances SET status = 'sent', tx_hash = ?, raw_tx = ?, nonce = ?, buys = ?, updated_at = ? WHERE memo = ? AND status = 'pending' AND ${limitLive}`)
        .run(hash, raw, nonce, JSON.stringify(buys.map((b) => ({ ticker: b.ticker, usdcIn: String(b.usdcIn) }))), Date.now(), r.memo, r.limit_hash);
      if (!claimed.changes) throw new Error("selling was stopped first; nothing was broadcast");
    });
    console.log(`rebalance sent for ${r.account}: ${BASESCAN}/tx/${hash}`);
  } catch (e) {
    console.error(new Date().toISOString(), `rebalance ${r.memo}:`, e instanceof Error ? e.message : e, sending ? "(it may have reached Base)" : "");
    if (!sending) db.prepare("UPDATE rebalances SET updated_at = ? WHERE memo = ? AND status = 'pending'").run(Date.now(), r.memo); // to the back of the line
  }
}

type Sale = { hash: Hex; account: Hex; ticker: string; units: number; permission: string; signature: Hex; status: string; tx_hash: Hex | null; nonce: number | null; created_at: number; updated_at: number };
const saleUpdate = (hash: Hex, fields: Record<string, unknown>) => db.prepare(`UPDATE sales SET ${Object.keys(fields).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE hash = ?`).run(...(Object.values(fields) as never[]), Date.now(), hash);
const SALE_WAITS = new Set(["IsPaused", "BadFeed"]); // passing: the order waits, until it lapses

/**
 * 6d. Carry out one sell order a wallet signed: NestSeller approves it with the signature and sells exactly its shares
 * for at least its USDC, to that wallet, in one transaction the operator pays for.
 */
async function sales() {
  if (!SELLER) return;
  db.prepare("UPDATE sales SET status = 'skipped', reason = ?, updated_at = ? WHERE status = 'pending' AND json_extract(permission, '$.end') * 1000 < ?")
    .run("The order lapsed before Nest could carry it out. Nothing was sold.", Date.now(), Date.now() + 30_000);
  if (wallet) {
    if (sentBuys() > 0 || (await onItsWay())) return;
    if ((await publicClient.getBalance({ address: operator!.address })) < MIN_BUY_BALANCE) return;
  }
  const s = db.prepare("SELECT * FROM sales WHERE status = 'pending' ORDER BY updated_at LIMIT 1").get() as Sale | undefined;
  if (!s) return;
  let sending = false;
  try {
    const permission = asStruct(JSON.parse(s.permission));
    const data = concat([encodeFunctionData({ abi: sellerAbi, functionName: "sell", args: [permission, s.signature, POOLS[s.ticker].pool] }), builderSuffix()]);
    const trial = await trialRun(data, SELLER);
    if (!trial.ok) {
      if (trial.error === "InvalidSignature" || trial.error === "BadPermission") return void saleUpdate(s.hash, { status: "failed", reason: "Your wallet's signature for this sale no longer checks out. Nothing was sold." });
      if (SALE_WAITS.has(trial.error)) return void saleUpdate(s.hash, {}); // to the back of the line
      return void saleUpdate(s.hash, { status: "failed", reason: trial.error === "Slippage" ? "The pool now pays less than the least you set. Nothing was sold; price the sale again."
        : trial.error === "AfterSpendPermissionEnd" ? "The order lapsed before Nest could carry it out. Nothing was sold."
        : trial.error === "ExceededSpendPermission" ? "This order was already carried out." : `Base refused the sale (${trial.error}). Nothing was sold.` });
    }
    if (!wallet) return void console.log(`[dry run] would sell ${s.units / 1e8} ${s.ticker}c for ${s.account}`);
    if (!withinToday("sends", SENDS_A_DAY)) return;
    const hash = await send(SELLER, data, (hash, _raw, nonce) => {
      sending = true;
      if (!db.prepare("UPDATE sales SET status = 'sent', tx_hash = ?, nonce = ?, updated_at = ? WHERE hash = ? AND status = 'pending'").run(hash, nonce, Date.now(), s.hash).changes) throw new Error("the order closed first; nothing was broadcast");
    });
    console.log(`sale sent for ${s.account}: ${BASESCAN}/tx/${hash}`);
  } catch (e) {
    console.error(new Date().toISOString(), `sale ${s.hash}:`, e instanceof Error ? e.message : e, sending ? "(it may have reached Base)" : "");
    if (!sending) saleUpdate(s.hash, {});
  }
}

/** Settle sales already sent, from their receipts. One whose nonce went to something else goes back in line: an order runs once on chain whatever happens. */
async function settleSales() {
  if (!SELLER || !operatorAddress) return;
  for (const s of db.prepare("SELECT * FROM sales WHERE status = 'sent'").all() as Sale[]) try {
    const receipt = await publicClient.getTransactionReceipt({ hash: s.tx_hash! }).catch((e) => { if (e?.name === "TransactionReceiptNotFoundError") return null; throw e; });
    if (receipt?.status === "success") {
      const sold = receipt.logs.filter((l) => l.address.toLowerCase() === SELLER!.toLowerCase()).map((l) => { try { return decodeEventLog({ abi: sellerAbi, data: l.data, topics: l.topics }); } catch { return null; } }).find((e) => e?.eventName === "Sold");
      saleUpdate(s.hash, { status: "done", proceeds: sold ? Number((sold.args as { proceeds: bigint }).proceeds) : null, reason: null });
    } else if (receipt) saleUpdate(s.hash, { status: "failed", reason: "Base refused the sale. Nothing was sold." });
    else if (s.nonce !== null && (await publicClient.getTransactionCount({ address: operatorAddress })) > s.nonce) saleUpdate(s.hash, { status: "pending", tx_hash: null, nonce: null });
  } catch (e) {
    console.error(new Date().toISOString(), `settle sale ${s.hash}:`, e instanceof Error ? e.message : e);
  }
}

/**
 * 7. Buys an approved agent made from its seat for a Nest wallet: the router's Invested events for Nest's accounts whose
 * memo is not one of the operator's own buys (an agent's memo is hashed with the wallet and the agent). Read only.
 */
async function agentBuys() {
  if (!AGENTS || !ROUTER) return;
  const accounts = (db.prepare("SELECT address FROM accounts").all() as { address: Hex }[]).map((a) => a.address);
  const cursor = BigInt(state("agent_block") ?? String(AGENTS_FROM - 1n)), latest = await publicClient.getBlockNumber();
  const insert = db.prepare("INSERT OR IGNORE INTO agent_buys (tx_hash, log_index, account, agent, stock, usdc_in, stock_out, block_number, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const ours = db.prepare("SELECT 1 FROM investments WHERE memo = ?");
  const STEP = 5_000n, last = cursor + 10n * STEP < latest ? cursor + 10n * STEP : latest; // catches up 50k blocks a tick
  for (let from = cursor + 1n; from <= last; from += STEP) {
    const end = from + STEP - 1n < last ? from + STEP - 1n : last;
    for (let i = 0; i < accounts.length; i += SCAN_ADDRESSES) {
      const logs = await publicClient.getLogs({ address: ROUTER, event: routerAbi.find((x) => x.type === "event" && x.name === "Invested") as never, args: { account: accounts.slice(i, i + SCAN_ADDRESSES) } as never, fromBlock: from, toBlock: end });
      for (const l of logs as unknown as { args: { account: Hex; stock: Hex; usdcIn: bigint; stockOut: bigint; memo: Hex }; transactionHash: Hex; logIndex: number; blockNumber: bigint }[]) {
        if (ours.get(l.args.memo)) continue;
        const [tx, block] = await Promise.all([publicClient.getTransaction({ hash: l.transactionHash }), publicClient.getBlock({ blockNumber: l.blockNumber })]);
        if (tx.to?.toLowerCase() !== AGENTS.toLowerCase() || tx.from.toLowerCase() === operatorAddress?.toLowerCase()) continue; // not an agent from its seat
        insert.run(l.transactionHash, l.logIndex, l.args.account.toLowerCase(), tx.from.toLowerCase(), l.args.stock.toLowerCase(), Number(l.args.usdcIn), Number(l.args.stockOut), Number(l.blockNumber), Number(block.timestamp) * 1000);
      }
    }
    setState("agent_block", String(end));
  }
}

/** What each leg delivered, from the router's Invested events. */
function delivered(logs: readonly { address: Hex; topics: readonly Hex[]; data: Hex }[]) {
  return JSON.stringify(logs.filter((l) => l.address.toLowerCase() === ROUTER?.toLowerCase()).flatMap((l) => {
    try {
      const e = decodeEventLog({ abi: routerAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
      if (e.eventName !== "Invested") return [];
      const { stock, usdcIn, stockOut } = e.args as { stock: Hex; usdcIn: bigint; stockOut: bigint };
      return [{ stock, usdcIn: String(usdcIn), stockOut: String(stockOut) }];
    } catch { return []; }
  }));
}

export async function tick() {
  const accounts = activeAccounts();
  const byAccount = new Map(accounts.map((a) => [a.address, a]));
  // Each stage stands alone: Base failing one of them must not hold up the others. Cancelling permissions comes before
  // any new buy, so a turn-off is on chain before the operator spends again.
  const stages: [string, () => Promise<unknown>][] = [["scan", () => scan(accounts)], ["settle", settle], ["settle rebalances", settleRebalances], ["settle sales", settleSales], ["unstick", unstick], ["revoke", revokes], ["plan", () => plan(byAccount)], ["execute", () => execute(byAccount)], ["sell", sales], ["rebalance", () => rebalances(byAccount)], ["agent buys", agentBuys]];
  for (const [name, stage] of stages) try { await stage(); } catch (e) { console.error(new Date().toISOString(), `${name}:`, e instanceof Error ? e.message : e); }
}

// Single flight: a slow tick is never overlapped by the next one.
if (import.meta.url === `file://${process.argv[1]}`) {
  // Every live transaction must carry the builder code: it is how Base credits usage, and /proof counts on it.
  if (wallet && builderSuffix() === "0x") { console.error("Set BUILDER_CODE before running with OPERATOR_KEY."); process.exit(1); }
  if (!ROUTER) console.log("NEXT_PUBLIC_ROUTER is not set: deposits are recorded and planned, nothing is bought.");
  console.log(wallet ? `operator ${operator!.address} live` : `dry run (no OPERATOR_KEY)${operatorAddress ? ` as ${operatorAddress}` : ""}`);
  if (process.argv.includes("--once")) { await tick(); process.exit(0); } // one tick, then stop
  let running = false;
  const loop = async () => {
    if (running) return;
    running = true;
    try { await tick(); } catch (e) { console.error(new Date().toISOString(), e instanceof Error ? e.message : e); } finally { running = false; }
  };
  loop();
  setInterval(loop, TICK_MS);
}
