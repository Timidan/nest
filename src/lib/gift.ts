// Nest gift boxes: a sign-up gift of a random amount of USDC, sent into a new user's Nest (their wallet, or one of
// their private pay links) once their rule is on, so the gift is invested by the rule they just set.
//
// The amounts are fixed before the first claim: `boxes` makes N amounts that add up to exactly the total, each between
// a floor and a ceiling, shuffles them and hands them out in that order. A fingerprint of the shuffled list (with a
// secret salt) is printed first; `reveal` prints the list and the salt afterwards, so anyone can check nothing was
// changed. The site never shows an amount except to the person opening that box.
//
// Who can claim: one person per one-time code (the team hands the codes out), one gift per account, only with a rule
// on (which carries the signed not-a-US-person statement), never from the US. A code is the real gate: a passkey
// wallet costs nothing to make, so anything open to everyone would be claimed by one person many times.
//
// The worker (no arguments) sends each claimed gift from the gift wallet (GIFT_KEY, its own small key) as a plain USDC
// transfer with Nest's builder code. Each transaction is signed and saved before it is broadcast, so a restart sends
// the same one again and can never pay a box twice. Without GIFT_KEY it is a dry run.
//
//   node src/lib/gift.ts boxes --total 15 --count 30 --min 0.30 --max 1.00   make the boxes and one code per box
//   node src/lib/gift.ts reveal                                              print the list and the salt
//   node src/lib/gift.ts                                                     run the worker
import { createHash, randomBytes, randomInt } from "node:crypto";
import { concat, createWalletClient, encodeFunctionData, http, keccak256, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { builderSuffix, erc20Abi, publicClient, RPC, USDC } from "./chain.ts";
import { getDb } from "./db.ts";

export const GIFT_ADDRESS = (process.env.GIFT_ADDRESS?.toLowerCase() || undefined) as Hex | undefined;
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nest.timidan.xyz";
const MAX_TRIES = 3;
const transferAbi = parseAbi(["function transfer(address to, uint256 value) returns (bool)"]);
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const state = (k: string) => (getDb().prepare("SELECT value FROM state WHERE key = ?").get(k) as { value: string } | undefined)?.value;
const setState = (k: string, v: string) => getDb().prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(k, v);

/** N amounts in cents, each from `min` to `max`, adding up to exactly `total`, in random order. A few run large: the
 * spare cents above the floor are split by random weights with a long tail, then handed out a cent at a time. */
export function planBoxes(total: number, count: number, min: number, max: number): number[] {
  if (!(count > 0 && min > 0 && min <= max && count * min <= total && total <= count * max)) throw new Error(`${count} boxes of ${min} to ${max} cents cannot add up to ${total}`);
  const boxes = Array<number>(count).fill(min);
  let spare = total - count * min;
  const w = boxes.map(() => -Math.log(1 - randomInt(1, 1_000_000) / 1_000_000)); // exponential weights
  const sum = w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < count; i++) { const add = Math.min(max - min, Math.floor((spare * w[i]) / sum)); boxes[i] += add; }
  spare = total - boxes.reduce((a, b) => a + b, 0);
  while (spare > 0) { const i = randomInt(count); if (boxes[i] < max) { boxes[i]++; spare--; } }
  for (let i = count - 1; i > 0; i--) { const j = randomInt(i + 1); [boxes[i], boxes[j]] = [boxes[j], boxes[i]]; } // Fisher-Yates
  return boxes;
}

const CODE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // no 0/O, 1/I/L
const newCode = () => Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
const fingerprint = (rows: { n: number; amount: number }[], salt: string) => createHash("sha256").update(JSON.stringify(rows.map((r) => [r.n, r.amount])) + salt).digest("hex");

/** What a code's holder sees before claiming: no amounts, only whether it can still be used and how many are left. */
export function giftState(code: string) {
  const db = getDb();
  const c = db.prepare("SELECT used_at FROM gift_codes WHERE code = ?").get(code) as { used_at: number | null } | undefined;
  const left = (db.prepare("SELECT COUNT(*) AS n FROM gift_boxes WHERE status = 'sealed'").get() as { n: number }).n;
  if (!c) return { state: "unknown" as const, left };
  if (c.used_at) {
    const b = db.prepare("SELECT n, amount, status, tx_hash FROM gift_boxes WHERE code = ?").get(code) as { n: number; amount: number; status: string; tx_hash: string | null } | undefined;
    return { state: "claimed" as const, left, amount: b ? b.amount / 1e6 : undefined, sent: b?.status === "sent", tx: b?.status === "sent" ? b.tx_hash : null };
  }
  return { state: left ? ("open" as const) : ("empty" as const), left, open: !!GIFT_ADDRESS };
}

type Claim = { code: string; account: string; to: string; privately: boolean };
/**
 * Claims the next box for a code. Everything is checked and written in one database transaction, so two claims at once
 * can neither use one code twice nor take one box twice. The gift wallet must hold enough for every gift not yet sent.
 */
export async function claimGift({ code, account, to, privately }: Claim): Promise<{ amount: number } | { error: string; status: number }> {
  if (!GIFT_ADDRESS) return { error: "Gifts are not open yet.", status: 503 };
  const db = getDb();
  account = account.toLowerCase(); to = to.toLowerCase();
  if (!db.prepare("SELECT 1 FROM permissions WHERE account = ? AND revoked_at IS NULL").get(account)) return { error: "Set your rule first. The gift is invested by it.", status: 409 };
  if (!privately && to !== account) return { error: "A gift goes to your own Nest wallet.", status: 400 };
  if (privately && !db.prepare("SELECT 1 FROM boxes WHERE box = ? AND bad = 0 AND ok > ?").get(to, Date.now() - 3_600_000)) return { error: "That private link is not ready. Make a link first, or claim to your wallet.", status: 409 };
  const balance = Number(await publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [GIFT_ADDRESS] }));
  db.exec("BEGIN IMMEDIATE");
  try {
    const c = db.prepare("SELECT used_at FROM gift_codes WHERE code = ?").get(code) as { used_at: number | null } | undefined;
    if (!c) throw new Said("That gift code is not one of ours.", 404);
    if (c.used_at) throw new Said("That gift has already been opened.", 409);
    if (db.prepare("SELECT 1 FROM gift_accounts WHERE account = ?").get(account)) throw new Said("This wallet has already opened a gift.", 409);
    const box = db.prepare("SELECT n, amount FROM gift_boxes WHERE status = 'sealed' ORDER BY n LIMIT 1").get() as { n: number; amount: number } | undefined;
    if (!box) throw new Said("Every gift has been opened.", 410);
    const owed = (db.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM gift_boxes WHERE status IN ('claimed', 'sending')").get() as { n: number }).n;
    if (owed + box.amount > balance) throw new Said("Gifts are paused for a moment while the gift wallet is topped up. Try again soon.", 503);
    const now = Date.now();
    db.prepare("UPDATE gift_codes SET used_at = ? WHERE code = ?").run(now, code);
    db.prepare("INSERT INTO gift_accounts (account, claimed_at) VALUES (?, ?)").run(account, now);
    db.prepare("UPDATE gift_boxes SET status = 'claimed', to_address = ?, private = ?, code = ?, claimed_at = ?, updated_at = ? WHERE n = ?").run(to, privately ? 1 : 0, code, now, now, box.n);
    db.exec("COMMIT");
    return { amount: box.amount / 1e6 };
  } catch (e) {
    db.exec("ROLLBACK");
    if (e instanceof Said) return { error: e.message, status: e.status };
    throw e;
  }
}
class Said extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } }

/** Sends every claimed gift, one at a time. A transaction is saved before it goes out; one already saved is re-sent as is. */
export async function sendGifts(wallet: ReturnType<typeof createWalletClient> | undefined) {
  const db = getDb();
  const rows = db.prepare("SELECT n, amount, to_address, status, raw_tx, tx_hash, attempts FROM gift_boxes WHERE status IN ('claimed', 'sending') ORDER BY claimed_at").all() as
    { n: number; amount: number; to_address: Hex; status: string; raw_tx: Hex | null; tx_hash: Hex | null; attempts: number }[];
  for (const r of rows) {
    if (!wallet) { log(`[dry run] would send box ${r.n}`); continue; }
    let raw = r.raw_tx, hash = r.tx_hash;
    if (r.status === "claimed") {
      const req = await wallet.prepareTransactionRequest({
        account: wallet.account!, chain: base, to: USDC,
        data: concat([encodeFunctionData({ abi: transferAbi, functionName: "transfer", args: [r.to_address, BigInt(r.amount)] }), builderSuffix()]),
      });
      raw = await wallet.signTransaction(req as never);
      hash = keccak256(raw!);
      db.prepare("UPDATE gift_boxes SET status = 'sending', raw_tx = ?, tx_hash = ?, updated_at = ? WHERE n = ?").run(raw, hash, Date.now(), r.n);
    }
    await publicClient.sendRawTransaction({ serializedTransaction: raw! }).catch(() => {}); // already in or already mined: the receipt says which
    const receipt = await publicClient.waitForTransactionReceipt({ hash: hash!, timeout: 90_000 }).catch(() => null);
    if (!receipt) { log(`box ${r.n}: not mined yet, will look again`); continue; } // ponytail: a dropped transaction is re-sent each tick with its nonce; never replaced
    if (receipt.status === "success") { db.prepare("UPDATE gift_boxes SET status = 'sent', raw_tx = NULL, updated_at = ? WHERE n = ?").run(Date.now(), r.n); log(`box ${r.n} sent ${hash}`); }
    else db.prepare("UPDATE gift_boxes SET status = ?, raw_tx = NULL, tx_hash = NULL, attempts = attempts + 1, updated_at = ? WHERE n = ?").run(r.attempts + 1 >= MAX_TRIES ? "failed" : "claimed", Date.now(), r.n);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, ...args] = process.argv.slice(2);
  const arg = (name: string, d: number) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : d; };
  const db = getDb();
  if (cmd === "boxes") {
    if ((db.prepare("SELECT COUNT(*) AS n FROM gift_boxes").get() as { n: number }).n) { console.error("The boxes are already made. They are fixed once made."); process.exit(1); }
    const cents = (x: number) => Math.round(x * 100);
    const amounts = planBoxes(cents(arg("total", 15)), arg("count", 30), cents(arg("min", 0.3)), cents(arg("max", 1)));
    const salt = randomBytes(16).toString("hex"), now = Date.now();
    const rows = amounts.map((a, i) => ({ n: i + 1, amount: a * 10_000 })); // cents to USDC units
    db.exec("BEGIN");
    for (const r of rows) db.prepare("INSERT INTO gift_boxes (n, amount) VALUES (?, ?)").run(r.n, r.amount);
    const codes = rows.map(() => newCode());
    for (const c of codes) db.prepare("INSERT INTO gift_codes (code, created_at) VALUES (?, ?)").run(c, now);
    db.exec("COMMIT");
    setState("gift_salt", salt); setState("gift_fingerprint", fingerprint(rows, salt));
    console.log(`${rows.length} boxes, $${(rows.reduce((s, r) => s + r.amount, 0) / 1e6).toFixed(2)} in all. Fingerprint (publish it before the first claim): ${state("gift_fingerprint")}`);
    console.log("Claim links, one per person:");
    for (const c of codes) console.log(`${SITE}/gift/${c}`);
  } else if (cmd === "reveal") {
    const rows = db.prepare("SELECT n, amount FROM gift_boxes ORDER BY n").all() as { n: number; amount: number }[];
    console.log(JSON.stringify(rows.map((r) => [r.n, r.amount])), `salt ${state("gift_salt")}`, `fingerprint ${fingerprint(rows, state("gift_salt") ?? "")}`);
  } else {
    const key = process.env.GIFT_KEY as Hex | undefined;
    const account = key ? privateKeyToAccount(key) : undefined;
    const wallet = account ? createWalletClient({ account, chain: base, transport: http(RPC) }) : undefined;
    if (account && GIFT_ADDRESS && account.address.toLowerCase() !== GIFT_ADDRESS) { console.error("GIFT_KEY is not GIFT_ADDRESS's key."); process.exit(1); }
    log(`gift worker${wallet ? ` as ${account!.address}` : " (dry run: no GIFT_KEY)"}`);
    const once = process.argv.includes("--once");
    for (;;) {
      try { await sendGifts(wallet); } catch (e) { log("tick failed:", (e as Error).message); }
      if (once) break;
      await new Promise((r) => setTimeout(r, 4_000));
    }
    process.exit(0);
  }
}
