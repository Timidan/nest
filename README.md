# Nest

**Your pay lands in your own wallet and invests itself.**

Nest is for people paid in USDC. You sign in with a passkey, set one rule (for example: keep 80%, invest 20% in Nvidia and Anthropic, at most $20 a week), and from then on every payment that lands in your wallet is split by that rule. The invested part buys Coinbase's tokenized stocks on Base and the stock arrives in the same wallet. Nest never holds your money.

Built for Base's Stocks Maxxing Season, Programmable Stock Markets track.

> **Status, 8 December 2026:** the router and the private pay pool are live on Base mainnet, and Nest has made its first real buys and private payouts, all from the team's own wallet. The app is not hosted yet, so it has no outside users. Nothing below is a claim of outside usage.

| | |
|---|---|
| App | not hosted yet |
| Usage numbers (accounts, payments, buys, each with its Basescan link) | on the home page, once hosted |
| StockRouter | [0xac124f…3c55 on Basescan](https://basescan.org/address/0xac124f448e135DC460ffa08aA8b3C68E7b093c55) |
| Private pay pool | [0x2C77d4…d34b on Basescan](https://basescan.org/address/0x2C77d453E3ac7E2879b18e76D14c7D92A875d34b) |
| Nest skill for Bankr | `skills/nest/`, not published yet |
| Demo video | not recorded yet |

**Try it without a wallet.** On the home page, set a rule and press **Try it on Base**. One payment runs through Nest's contract on Base's live state (`eth_simulateV1`: the real Aerodrome pools, Coinbase stock tokens and Chainlink feeds at that block) and the page shows the tokens it buys, the price paid and the Chainlink price beside it. It is a rehearsal: nothing is sent, saved or counted on `/proof`. Signed in, it starts from what your wallet already holds, so it shows where your next payment goes.

## How it works

1. **Sign in with a passkey.** This makes a Base Account: a smart wallet you own, with no seed phrase.
2. **Set your rule.** Drag the split between kept and invested, pick stocks or a basket (AI, Big tech, Frontier), weight them, pick a weekly limit. A mix can be shared as a link that fills someone else's rule.
3. **Sign once.** You sign a Coinbase spend permission: Nest's router may take up to your weekly limit in USDC, and only to buy the stocks you picked. Your whole rule is part of what you sign: the picks, the split and the weights. The server reads the rule back out of the signed permission, so nobody can save a different one against your signature.
4. **Get paid.** Send USDC on Base to your address from an exchange, a client or yourself, or share your pay link (`/pay/<address>`): a client with a Base Account pays it in one tap, with Nest's builder code attached to their transaction (built; not yet tried with a real passkey, so the builder-code credit is unverified).
5. **It invests.** Within a minute (or once Base has settled the payment, if your rule asks to wait) the operator sees the payment, takes the invest share through the permission, gives it to the stocks furthest below their target weight (so the mix rebalances with new money and nothing is sold), buys on Aerodrome and sends the stock to your wallet with a memo. The rest stays as USDC, untouched.
6. **Turn it off any time, at no cost.** You sign a short message (no transaction, no network fee). Nest stops at once and its operator cancels the permission on chain through the router. You can also revoke it yourself, straight on Coinbase's permission manager, without Nest.

## Private pay links

A client can pay a link that never shows the freelancer's wallet. Each link is its own payment address; a sweep moves what lands there into a pool as fixed-size notes ($5 to $100, and down to a cent for a small first payment), and Nest's payout worker pays each note to the wallet with a zero-knowledge proof (PLONK, on the PSE powers of tau), at a shared daily time with a random hold of up to a week, or the same day if the link asks. Nothing on chain links the payment address to the wallet. The pool has no owner over funds: no upgrade, no rescue. A recovery file the user saves pays every note out without Nest. The wallet then invests the payout by its rule like any other payment. The app shows each link's payments, and works out what has been paid out in the browser from the link's secret, so Nest's server never answers that for anyone.

## Indexes and rebalancing

- **Indexes:** AI, Big tech and Frontier, at equal weight, each member with a Chainlink feed and a deep Aerodrome pool. Follow one in a tap; it fills the rule.
- **Rebalancing with new pay (live):** every payment buys the stocks furthest below the rule's target first, so the mix drifts back without selling. Your stocks shows each stock's share against target and where the next payments go.
- **Rebalancing with sales (deployed 8 Dec, first live run pending):** `NestRebalancer` sells some of a stock that is over target and, in the same transaction, buys stocks of the user's own signed mix (its stocks and their weights) with at least 99% of the proceeds, all delivered to the user's wallet. Valued at Chainlink prices (every stock of the mix freshly priced), the sold stock must start over its target and each bought stock under its own, none may cross its target, and the wallet must end closer to its signed weights: it can only move a user toward their own mix, never to cash or away from it, and within one signed mix it can sell at most about 1.07 times the wallet's excess over target. For limits signed through Nest's own page, Nest keeps one mix live per wallet: it records each limit before the wallet signs it and cancels the old ones on chain before it reserves new ones. It works under a weekly sell limit the user signs per stock, at no worse than 3% from a Chainlink price updated in the last 6 hours (an older price refuses). It has no owner; pools, feeds, operator and pause come from the router. In the app, Your stocks → "N points off your mix" → Allow selling signs one weekly limit per held stock (a quarter of it, 90 days); the operator then rebalances at most once a week (or when you press Rebalance now), pays the gas, and Activity shows what it sold and bought. Stop selling cancels the limits on chain. Off until the rebalancer is deployed, which needs the owner's key.
- **Nest on Bankr:** in the app, "Use with Bankr" gives the prompts for a Bankr agent filled with your own mix, split and pay link (the skill's `--mix` follows a Nest account's mix and weights); the landing page shows the same under the indexes. A Bankr skill (`skills/nest/`) runs the same engine on a Bankr wallet: invest a sum or a share of every payment into an index, rebalance by selling what is over and buying what is under, read a Nest wallet's buys, pay a Nest link. Its scripts have no dependencies, rehearse every transaction on live Base at the exact gas limit they hand over, set each swap's floor from Chainlink and the rehearsed price, and append Nest's builder code.

## What Nest uses from Base and Coinbase

| Piece | What it does here |
|---|---|
| Coinbase tokenized stocks (B20) | The stocks bought. Delivered with `transferWithMemo` so each buy is traceable to the payment that caused it. |
| Base Account (passkey smart wallet) | Sign-in and self-custody. `@base-org/account`. |
| Spend permissions (`SpendPermissionManager`) | The weekly limit the user signs. The router can never take more. |
| Builder Codes (ERC-8021) | `bc_q71lm5s5` is appended to every transaction Nest sends: approving a permission, each buy, and each revoke. Pay-link payments carry it too (not yet tried with a real passkey). |
| Base Pay (`pay()`) | Pay links: a client pays USDC into a Nest account from their own Base Account. |
| Aerodrome Slipstream | Where the stock is bought: each stock's deepest USDC pool, taken from the pool factory. |
| Chainlink stock price feeds | The price floor inside the contract. |

## What keeps users safe

### What the contract enforces, even with a stolen operator key

The server key that submits buys (the operator) is the weakest point, so the contract assumes it can be stolen. `contracts/src/StockRouter.sol`:

- **It cannot choose where stock goes.** Stock is always sent to the account that signed the permission.
- **It cannot buy a stock you did not pick.** Your picks are signed into the permission; anything else reverts (`NotPicked`).
- **It cannot overpay.** Every buy must return at least 97% of the tokens the stock's Chainlink price implies (so it pays at most about 3.1% over that price), or 92% when the feed is more than six hours old (about 8.7% over), and nothing at all on a feed older than four days. The minimum is rounded up to a whole stock unit, so a buy too small to price fairly is refused, and so is a buy the pool cannot fill in full.
- **It cannot exceed the weekly limit you signed.** Coinbase's `SpendPermissionManager` enforces it for each permission. That limit is per permission and per fixed seven-day period counted from when the permission starts: a stolen key could spend one period's limit just before it resets and the next just after, and an older permission not yet revoked counts separately. The stricter rule (at most your limit in any seven days, across every permission) is kept by Nest's own operator.
- **It cannot reuse a payment id.** The router refuses a payment id it has already used (`AlreadyInvested`). Nest's own operator derives each id from the payment itself, so it invests a payment once, with one rare exception when Base reorders its newest blocks (see below). The router cannot see payments, though: a stolen key could make up new ids, and is limited by your allowance, not by what you were paid.
- **It cannot use a permission that has been revoked.** You can revoke yours directly on Coinbase's permission manager at any time, without Nest.
- **It cannot change the rules.** Pools are allowlisted by a separate owner key, only if the Slipstream factory made them and they pair USDC with a Coinbase stock token. The owner can pause everything. The owner and the operator can never be the same key: the contract refuses it at deployment, when the operator is changed and when ownership is handed over. That owner key is trusted: it names each pool's price feed and the operator, so a stolen owner key could point a pool at a false feed. It can be handed to another key (a multisig, say) in two steps: the owner names the next owner, and nothing changes until that address accepts.

A stolen key could still do this much: turn USDC in your wallet into the stocks you picked, up to your weekly limit, at a price within the band above, ignoring your split and weights. By pushing the pool's price up first and selling straight after, the thief keeps the overpayment: up to about 3.1% of each buy, or 8.7% when the feed is more than six hours old. It could also cancel permissions. It cannot send your USDC or your stock anywhere but your own wallet.

Known limit: the floor is measured against the feed's last price. The feeds run five days a week and hold the last close over weekends and holidays, so if a stock has really fallen since then, a stolen operator key could still buy it at up to 8.7% above that old price: whatever the stock is worth now. If it has halved since, that is more than double its market price. The loss is capped by each user's allowance. The floor also assumes one USDC is worth one dollar. (If it has risen by more than about 8.7%, buys simply stop.) The same wider band applies on a trading day to any feed that has gone six hours without an update. Only the 11 stocks with a Chainlink feed can be bought: NVDA, GOOGL, AMZN, META, SPCX, ANT, SNDK, MSTR, AAPL, TSLA, MSFT.

### What Nest's own operator does (a thief would not)

- **It follows your split and weights**, which are part of what you sign, so the server cannot be given a different rule against your signature.
- **It cancels a permission you ended.** When you turn off or change your rule, the operator revokes the old permission on chain through the router (`revoke`) and pays the fee.
- **It does not first send a buy after you turn off.** A buy is sent only while its permission is still the live one. A buy that was already on its way when you turned off can still complete, and the app says so.
- **It counts the week across rule changes.** At most your limit in any seven days, across every permission you have had.
- **It takes a new sign-up only while it can serve it.** Each permission is one the operator will later pay to approve and to cancel, so a new rule is accepted only while the operator's ETH covers that for every permission it already holds.
- **It can wait for Base to settle a payment, if you ask.** By default a payment is invested about a minute after it lands. That leaves one rare case: if Base reorders its newest blocks, the same payment could be recorded and bought a second time, moving more of your USDC into your own picks than your split says (never past your weekly limit). A switch in your rule, signed with the rest of it, makes the operator wait until Base's safe block holds the payment (one to two minutes behind the newest block when measured on 7 Dec 2026; the app shows the live figure) and read the transfer again from that block before buying.
- **It settles on what the chain says.** Whether a permission is approved or revoked, and whether a payment was invested, are read from Base, never inferred from a transaction it sent. It sends one transaction at a time.

## Evidence so far

Coinbase's stock tokens are built into Base's node, so a local fork cannot run them. The buy path is tested with `eth_simulateV1` against live Base mainnet state instead:

| Check | Command | Result (5–6 Dec 2026) |
|---|---|---|
| Buy $5 of NVDAc through a real smart wallet and permission, builder code attached; an empty buy and a buy too small to return a token are refused | `node contracts/script/simulate.mjs` | pass |
| The same payment's buy sent a second time is refused (`AlreadyInvested`) | `node contracts/script/simulate.mjs` | pass |
| Over the weekly limit, a stock not picked, and a price 20% off the feed are each refused with the right error | same | pass |
| Buy $1 of each of the 11 stocks | `node contracts/script/simulate.mjs --all` | pass |
| Rehearse a payment by any rule from the app (same flow, live state) | `POST /api/rehearse`, the **Try it on Base** button | pass |
| Allowance, pause, fake pool, two-step ownership with owner and operator kept apart, and the rounded-up price floor, on a Base fork | `cd contracts && forge test` | 5 pass |
| Turning off: relayed through the router, and sent from the user's own wallet; the next buy is refused either way | `node contracts/script/simulate.mjs` | pass |
| The real operator, restarted for every tick with its database on disk: a first payment (approval, then buy), a buy recorded and never sent, a buy in the mempool at restart, a transaction the node dropped, turn-off with a buy never sent and with a buy on its way, a stuck transaction. Never bought twice, never first sent after a turn-off, never two at once, and the turned-off permission is revoked on chain | `node contracts/script/recover.mjs` on a local anvil chain (stand-in router and permission manager) | 23 checks pass |
| The operator, without a key, against live Base for an account that asked to wait: payments above Base's safe block are recorded and not planned, payments the safe block holds are planned, a recorded payment that is not in its block is dropped and the scan goes back over those blocks | `node contracts/script/settled.mjs` (reads live Base, has no key, sends nothing) | 5 checks pass (7 Dec 2026) |
| Rule maths: the split, weights and weekly limit | `pnpm test` | 3 tests pass |

| Private pool: notes, proofs, ceiling, pause, a small first payment, leftover cents waiting for the next payment, real USDC on a fork | `cd contracts && forge test` | 10 pass (8 Dec) |
| Private pay end to end: a client pays a link, the real payout worker sweeps and pays every note with real proofs, recovery with Nest offline, the operator invests the payout | `node contracts/script/private-e2e.mjs`, `private-invest-e2e.mjs` on local anvil | pass (8 Dec) |
| The private pool deployed on mainnet matches the reviewed build byte for byte | `node contracts/script/check-pool.mjs` | pass (8 Dec) |
| Every mainnet contract's source is published: StockRouter, PrivatePool, PlonkVerifier, PoseidonT3, PoseidonT4, PayBox, NestRebalancer | `bash contracts/script/verify-all.sh sourcify` ([Sourcify](https://sourcify.dev), shown by Blockscout); Basescan with `etherscan` | Sourcify pass (8 Dec); Basescan pending |
| NestRebalancer deployed on mainnet matches the frozen, reviewed build byte for byte and reads Nest's router | `REBALANCER=0xe91D5807CB4a691bA91e56e05332c26649E1BC7b node contracts/script/check-rebalancer.mjs` | pass (8 Dec) |
| Mainnet: a $0.75 private payment swept into three notes, each paid to the wallet with a proof, then invested by the rule | live on Base | done 8 Dec (team wallet) |
| NestRebalancer against Nest's deployed router: a real smart wallet sells 0.2 NVDAc above the floor and buys MSFTc with 99.5% of it; stranger, repeat, a buy outside the mix, buying back the sold stock, keeping cash, overspending, over the weekly limit, wrong permission, a grant that refreshes daily, a mix listing a stock twice, selling a stock under its target or buying one over it, a sale or a buy that crosses its target, pause, a feed 25% off, a disallowed pool, after a relayed turn-off, and a stale price anywhere in the mix (even on a stock not traded; counted on 8 Dec, when the real feeds were fresh) each refused with its exact error | `node contracts/script/simulate-rebalancer.mjs` (live Base state) | pass (8 Dec) |
| A plain wallet (as a Bankr wallet is) buys and sells a stock token on Aerodrome; a swap's gas must exceed its use by about 300k | `node research/eoa-swap-probe.mjs` | pass (8 Dec) |
| Bankr skill plans rehearsed on live Base: invest, a share of pay since a block, rebalance with sales, a $300 five-stock invest | `node skills/nest/scripts/plan.mjs …` | pass (8 Dec) |
| Rebalancing end to end on a local chain with stand-ins: limits reserved before the wallet signs and never used unsigned; the real operator approves a limit, plans the sale, sends one rebalance, survives a restart while it is unmined, settles it from done(memo), never sends twice; one mix at a time; a stop, a mix change mid-signing or a signed limit Nest never reserved each end with that limit cancelled on chain before anything new is reserved | `node contracts/script/rebalance-e2e.mjs` on local anvil | 27 checks pass (8 Dec) |
| The operator's own sale plan, run through the real NestRebalancer on Base state | `node contracts/script/simulate-rebalancer.mjs` | goes through (8 Dec) |
| Engine maths: price gate bands, invest, rebalance and sale plans, allocation in cents | `pnpm test` | 14 pass |

Not yet proven: the builder code showing as credited on Base's dashboard, the skill run from a real Bankr wallet, and any outside user.

## Run it

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

`/` is the landing page (usage numbers, indexes, Bankr), `/app` the app (a connected wallet goes straight there; without one it asks you to connect), `/terms` the terms and what is stored, `/design` the component gallery (development only). The operator loop runs with `node src/lib/operator.ts`; without `OPERATOR_KEY` it is a dry run that records and plans payments and sends nothing.

Going live is in [DEPLOY.md](DEPLOY.md), in order: rehearse, deploy the router with the owner's key (kept in Foundry's keystore, and different from the operator's), check it on Base, run one real payment from your own machine, then host.

## Layout

| Path | What |
|---|---|
| `contracts/src/StockRouter.sol` | The router |
| `contracts/src/PrivatePool.sol`, `contracts/zk/` | Private pay pool and its withdrawal circuit |
| `contracts/src/NestRebalancer.sol` | Sells over-target stock and buys the user's own mix in one transaction ([0xe91D…C7b](https://basescan.org/address/0xe91D5807CB4a691bA91e56e05332c26649E1BC7b)) |
| `src/lib/payout.ts`, `src/lib/recover.ts` | Private payout worker, and recovery without Nest |
| `skills/nest/` | The Nest skill for Bankr, and the engine (`scripts/lib/engine.mjs`) the app also uses |
| `src/lib/indexes.ts` | The indexes |
| `contracts/script/` | Deploy script, pool finder, mainnet-state simulation |
| `src/lib/operator.ts` | Watches payments, plans by rule, rehearses, buys; rebalances under sell limits |
| `src/lib/rules.ts` | How a payment is split |
| `src/app/` | The app, the proof page, terms and the API routes |
| `DEPLOY.md` | Going live on Base, step by step |

## Limits and rules

- Not available to US persons. Sign-up needs your statement that you are not one, and visitors from the US are refused.
- Stock tokens are issued by Coinbase and follow the share price. Holding them through Nest gives no shareholder rights.
- Nest is unaudited hackathon software. The default weekly limit is $20 for that reason.
- This is not investment advice. You choose the stocks and the split.
