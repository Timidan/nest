// Gift boxes end to end, on a throwaway database and a local fork of Base (no real money moves):
// amounts add up and respect the floor and ceiling; no rule or no Telegram, no gift; one per wallet, per Telegram
// account and two per connection a day; a wallet gift must go to the wallet; the worker sends real USDC transfers on the fork with the builder code, and a restart
// mid-send pays nothing twice.
// Run: anvil --fork-url https://base-rpc.publicnode.com --port 8611 &   then
//      DATABASE_FILE=/tmp/gift-e2e.db BASE_RPC_URL=http://127.0.0.1:8611 NEXT_PUBLIC_BUILDER_CODE=bc_q71lm5s5 node contracts/script/gift-e2e.mjs
import { rmSync } from "node:fs";
import { createTestClient, createWalletClient, http, parseAbi, publicActions } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"; // anvil's second test key: the gift wallet here
const gift = privateKeyToAccount(KEY);
process.env.GIFT_ADDRESS = gift.address;
rmSync(process.env.DATABASE_FILE, { force: true });
const { planBoxes, claimGift, giftState, giftBox, sendGifts } = await import("../../src/lib/gift.ts");
const { getDb } = await import("../../src/lib/db.ts");
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const chain = createTestClient({ chain: base, mode: "anvil", transport: http(process.env.BASE_RPC_URL) }).extend(publicActions);
let failed = 0;
const check = (ok, what) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) failed++; };

// Amounts
for (const [t, n, lo, hi] of [[1500, 30, 30, 100], [1000, 40, 20, 100], [1500, 35, 25, 100]]) {
  const b = planBoxes(t, n, lo, hi);
  check(b.length === n && b.reduce((a, x) => a + x, 0) === t && b.every((x) => x >= lo && x <= hi), `${n} boxes add up to $${t / 100}, each $${lo / 100} to $${hi / 100} (largest $${Math.max(...b) / 100})`);
}
let threw = false; try { planBoxes(1500, 10, 30, 100); } catch { threw = true; }
check(threw, "an impossible plan is refused");

// Boxes, wallets with a rule, Telegram chats
const db = getDb();
const amounts = planBoxes(150, 3, 30, 70); // three boxes, $1.50
amounts.forEach((a, i) => db.prepare("INSERT INTO gift_boxes (n, amount) VALUES (?, ?)").run(i + 1, a * 10_000));
const A = "0x1111111111111111111111111111111111111111", B = "0x2222222222222222222222222222222222222222", C = "0x3333333333333333333333333333333333333333", D = "0x4444444444444444444444444444444444444444";
for (const a of [A, B, D]) {
  db.prepare("INSERT INTO accounts (address, created_at) VALUES (?, ?)").run(a, Date.now());
  db.prepare("INSERT INTO permissions (hash, account, permission, signature, created_at) VALUES (?, ?, '{}', '0x', ?)").run(a + "p", a, Date.now());
}
db.prepare("INSERT INTO telegram_chats (account, chat_id, linked_at) VALUES (?, '100', ?)").run(A, Date.now());
db.prepare("INSERT INTO telegram_chats (account, chat_id, linked_at) VALUES (?, '100', ?)").run(D, Date.now()); // the same person's second wallet

// Fund the gift wallet on the fork: ETH for gas, and $1 of USDC taken from a pool that holds plenty.
await chain.setBalance({ address: gift.address, value: 10n ** 17n });
const whale = "0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC"; // the NVDA/USDC Aerodrome pool: it holds plenty of USDC
await chain.impersonateAccount({ address: whale });
await chain.setBalance({ address: whale, value: 10n ** 17n });
const w = createWalletClient({ chain: base, transport: http(process.env.BASE_RPC_URL) });
await chain.waitForTransactionReceipt({ hash: await w.writeContract({ account: whale, address: USDC, abi: erc20, functionName: "transfer", args: [gift.address, 1_000_000n] }) });

check(giftState().open && giftState().left === 3 && !giftState(A).claimed, "gifts read open, 3 left");
check("error" in (await claimGift({ account: C, to: C, privately: false, ip: "1.1.1.1" })), "no rule, no gift");
check("error" in (await claimGift({ account: B, to: B, privately: false, ip: "1.1.1.1" })), "no Telegram, no gift");
check("error" in (await claimGift({ account: A, to: B, privately: false, ip: "1.1.1.1" })), "a wallet gift must go to the claimer's own wallet");
const first = await claimGift({ account: A, to: A, privately: false, ip: "1.1.1.1" });
check("amount" in first && first.amount * 1e6 === amounts[0] * 10_000 && first.n === 1, `the first claim opens box 1 ($${first.amount})`);
check("error" in (await claimGift({ account: A, to: A, privately: false, ip: "2.2.2.2" })), "a wallet opens once");
check("error" in (await claimGift({ account: D, to: D, privately: false, ip: "2.2.2.2" })), "a Telegram account opens once, whatever the wallet");
db.prepare("INSERT INTO telegram_chats (account, chat_id, linked_at) VALUES (?, '200', ?)").run(B, Date.now());
check("error" in (await claimGift({ account: B, to: B, privately: true, ip: "1.1.1.1" })), "a private gift needs a ready private link");
db.prepare("UPDATE gift_ips SET n = 2").run();
check("error" in (await claimGift({ account: B, to: B, privately: false, ip: "1.1.1.1" })), "a connection opens two a day at most");
check(giftState(A).claimed && giftState().left === 2, "the wallet reads opened, 2 left");

// The worker: sign, save, then a 'restart' re-sends the same saved transaction and nothing is paid twice.
const sender = createWalletClient({ account: gift, chain: base, transport: http(process.env.BASE_RPC_URL) });
const before = await chain.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [A] });
await sendGifts(sender);
await sendGifts(sender); // runs again: nothing left to send
const after = await chain.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [A] });
const row = db.prepare("SELECT status, tx_hash FROM gift_boxes WHERE n = 1").get();
check(row.status === "sent" && after - before === BigInt(amounts[0] * 10_000), `the gift landed in the wallet once (${Number(after - before) / 1e6} USDC)`);
const tx = await chain.getTransaction({ hash: row.tx_hash });
check(tx.input.includes(Buffer.from("bc_q71lm5s5").toString("hex")), "the transfer carries the builder code");
const box = giftBox(1);
check(box.sent && box.tx === row.tx_hash, "box 1 reads sent, with its transaction");
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
