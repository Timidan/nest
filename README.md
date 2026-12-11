<div align="center">

<img src="src/app/icon.svg" width="72" alt="Nest" />

# Nest

**Your pay lands here and invests itself.**

Get paid in USDC to a wallet you own on Base. A rule you sign once turns a share of every payment into Coinbase's stock tokens, swapped on Aerodrome and checked against Chainlink. Nest never holds your money. You can also hand the wallet to an agent: approve Bankr, and it invests the wallet's own USDC within the limits you signed.

[![Base mainnet](https://img.shields.io/badge/Base-mainnet-0000FF?logo=coinbase&logoColor=white)](https://basescan.org/address/0xac124f448e135DC460ffa08aA8b3C68E7b093c55)
[![Contracts](https://img.shields.io/badge/contracts-verified%20on%20Basescan-363636?logo=solidity)](https://basescan.org/address/0xac124f448e135DC460ffa08aA8b3C68E7b093c55#code)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs)](src/app)
[![Checks](https://img.shields.io/badge/checks-forge%2C%20unit%2C%20end%20to%20end%2C%20live%20state-2ea44f)](#evidence)
[![License: MIT](https://img.shields.io/badge/license-MIT-000)](LICENSE)

**[Live site](https://nest.timidan.xyz)** · **[Telegram bot](https://t.me/nest_base_bot)** · **[Nest skill for Bankr](https://github.com/Timidan/nest-skill)** · **[A real buy on Basescan](https://basescan.org/tx/0xc01cbe02dbfddc98dcf5d48d531edf83f6a71f71779199c0e23ff8a49a340ddf)** · **[Bankr buying from its seat](https://basescan.org/tx/0xc6c98e9bc4cb5962cd92521ddbf2e3e90a926cccaa8498351d1788962361e83b)**

**StockRouter:** `0xac124f448e135DC460ffa08aA8b3C68E7b093c55` ([Basescan](https://basescan.org/address/0xac124f448e135DC460ffa08aA8b3C68E7b093c55))

<img src="docs/home.jpg" alt="Nest's home page: the rule you can try before signing in" width="880" />

</div>

---

## At a glance

Every number below is read from Base mainnet or from this repository. The transactions are linked in [Proof on mainnet](#proof-on-mainnet).

| | |
|---|---|
| Live | [nest.timidan.xyz](https://nest.timidan.xyz), on Base mainnet since 8 Dec 2026. Desktop and a phone layout of its own |
| Contracts | StockRouter, PrivatePool (with its PLONK verifier), NestRebalancer, NestAgents (agent seats, 10 Dec) and NestSeller (selling to USDC, 11 Dec), all on Base mainnet and all source verified on Sourcify; the first three on Basescan too |
| Usage (11 Dec) | Small, and all on Base. 4 accounts saved a rule (1 team, 3 outside). 9 USDC arrivals, $5.29: 3 sign-up eggs, 3 pool payouts of one $0.75 private payment, 1 direct $2 payment, and 2 of the team's own sale proceeds (reinvested by mistake before an 11 Dec fix). 9 buys by Nest, $3.48, for 3 wallets; the 2 outside wallets ($0.52) were both funded by eggs and have not paid in again yet. 1 buy by Bankr from its seat ($1.46), 1 rebalance, 3 sales to USDC ($1.99) |
| Private pay | One $0.75 payment through the pool: swept into three notes, each paid out with a zero-knowledge proof, then invested by the rule |
| Built on | Base Account (passkeys), Coinbase spend permissions, Builder Codes (`bc_q71lm5s5`), Coinbase stock tokens, Aerodrome Slipstream, Chainlink stock feeds |
| Works with | Telegram ([@nest_base_bot](https://t.me/nest_base_bot)) and Bankr agents: [the Nest skill](https://github.com/Timidan/nest-skill) ([submitted to Bankr's catalog](https://github.com/BankrBot/skills/pull/920)) and agent seats |
| Checks | 16 forge tests and 14 unit tests; end-to-end runs on local chains (23 operator checks, 27 rebalancing, 15 Telegram, private pay); buys, sales, agent seats, selling to USDC and turn-off rehearsed against live Base state ([Evidence](#evidence)) |

## The problem

Freelancers and remote workers paid in USDC have a wallet full of dollars and no habit of investing any of it. Doing it by hand means remembering, choosing, swapping and paying fees every time money lands. And a public payment address shows every client what you earn and hold.

## What Nest does

You sign one rule: how much of each payment to keep, which stocks to buy, and the most Nest may invest in a week. From then on every USDC payment that lands in your wallet is split by that rule, usually within a minute. The invested share buys Coinbase's stock tokens and the stock arrives in the same wallet. Clients can pay through a private link, so no transfer goes straight from them to you. Telegram tells you as it happens. Selling a stock back to USDC is one signature, and Nest pays the fee. An agent you approve, Bankr first, can invest for you from the same wallet. Turning it off is a free signature.

## Product

| | |
|---|---|
| <img src="docs/app.jpg" alt="The signed-in app on desktop" width="430" /> | <img src="docs/phone.jpg" alt="Nest on a phone: landing, balance, activity, stocks" width="430" /> |
| The app: balance, add money (public or private), activity, your stocks against your mix, Bankr and Telegram | On a phone: a wallet-style balance, three tabs, one line per transaction |

From the film (92 seconds; the pictures are drawn from the real payment below):

| | | |
|---|---|---|
| <img src="docs/private-pool.jpg" alt="A payment reaches the wallet through the zero-knowledge pool" width="285" /> | <img src="docs/buy.jpg" alt="Chainlink checks the price, Aerodrome swaps" width="285" /> | <img src="docs/rebalance.jpg" alt="Rebalancing the mix back to 50/50" width="285" /> |
| The $0.75 payment through the pool | The $0.125 buy: 0.00053 ANTc and 0.00047 NVDAc | Rebalancing, illustrated from the account's real 53/47 mix (one real rebalance has since run: see Proof) |

<img src="docs/film-telegram.jpg" alt="Nest's Telegram bot reporting a landed payment and the buy it made" width="560" />

<sub>The bot's messages for that payment, recreated in the film from its real text.</sub>

## Proof on mainnet

### One rule, then a private payment, transaction by transaction

All of it from the team's wallet [`0xea42…4a2c`](https://basescan.org/address/0xea42d3b1364c86daf72d42e9e049dd5c44974a2c), on 8 Dec 2026. The rule: keep 75%, invest 25% in NVIDIA and Anthropic at 50/50, at most $20 a week.

| When (UTC) | What happened | Transaction |
|---|---|---|
| 05:25:18 | The rule signed as a Coinbase spend permission (a signature, no transaction). Permission `0xc3a1…983e` | |
| before the first buy | Nest's operator approves the permission on chain and pays the fee | [`0xa4a347…`](https://basescan.org/tx/0xa4a3476d6f28aaa27147fd2b68f4b9f528a437a970b603177ba513e51ae4a8c0) |
| 07:48:03 | $0.75 USDC paid to the private link's own address [`0x0D07…5BEF`](https://basescan.org/address/0x0D07997A5789d7B92A5be6EbF8d7098A04195BEF) | [`0x92be24…`](https://basescan.org/tx/0x92be24f78f662e207fea797d3409ae27432597534b07caa3d644826e50d83744) |
| 07:48:33 | The sweep: the link's USDC goes into the pool as three notes, $0.50, $0.20 and $0.05 | [`0x15db6f…`](https://basescan.org/tx/0x15db6f0ba63b9d7fb72e79b8a897aa396e780148eb8ee67011bf509c4fe0dd70) |
| 07:50:51 | $0.05 paid out to the wallet with a PLONK proof | [`0x291254…`](https://basescan.org/tx/0x291254256c11d99740a48269d6103ad4d46985f8629ad5835fa75891f2080aea) |
| 07:51:31 | $0.20 paid out with a proof | [`0x050843…`](https://basescan.org/tx/0x050843b5541c2f96706bbdc42f761b3537adeb356d2e1815ed5e9d980a926b0a) |
| 07:52:12 | $0.50 paid out with a proof | [`0xeef184…`](https://basescan.org/tx/0xeef184d10a0caa951f3820adc5a8d84c25daee3303bb9caef6a1853b8f7ac3a2) |
| 07:53:49 | 25% of the $0.20 invested: $0.05 buys 0.00018650 NVDAc and 0.00021357 ANTc | [`0xa30257…`](https://basescan.org/tx/0xa302577be68faca05e52c5bbe1a15d73000ca5fd9d86cc017b7f2793e66973a4) |
| 07:54:20 | 25% of the $0.50 invested: $0.125 buys 0.00053401 ANTc and 0.00046624 NVDAc | [`0xc01cbe…`](https://basescan.org/tx/0xc01cbe02dbfddc98dcf5d48d531edf83f6a71f71779199c0e23ff8a49a340ddf) |
| 08:28:23 | 25% of the $0.05 invested: $0.0125 buys 0.00009361 NVDAc | [`0x59ddbc…`](https://basescan.org/tx/0x59ddbc2c01fb31bf34889040245e5cc9e08d3e1700c1d9e369a1106a44533a4e) |

Every buy carries Nest's builder code and a memo tying the stock to the payment that caused it. The link was set to pay out the same day; by default a note waits for a shared daily time plus a random hold of up to a week.

This test publishes the link between the payment address and the wallet on purpose, to show the flow. A real user's link is never published, and nothing on chain connects the two.

### An agent invests for the wallet, and the wallet sells back to USDC (11 Dec 2026)

Same wallet. After the router's operator was switched to NestAgents (block 68721438), the wallet approved a Bankr wallet in the app, and NestSeller went live.

| What happened | Transaction |
|---|---|
| Bankr's wallet [`0xA379…b26F`](https://basescan.org/address/0xA379d25b2289Fb92955f5B76c74CE0C72c7db26F), asked in chat to invest from its seat, buys $1.46 of Anthropic for the Nest wallet, paid with the Nest wallet's own USDC through its spend permission. The ANTc goes straight to the Nest wallet; Bankr's wallet pays only gas | [`0xc6c98e…`](https://basescan.org/tx/0xc6c98e9bc4cb5962cd92521ddbf2e3e90a926cccaa8498351d1788962361e83b) |
| The wallet signs a one-time sell order (no transaction, no fee); Nest's operator sends it: 0.00460 ANTc sold for $0.52, all of it to the wallet | [`0xf323da…`](https://basescan.org/tx/0xf323da621f47e402b8df875aa8cd841946e5d7690119816dba597a3717ad32b8) |
| The same for 0.00420 NVDAc, sold for $0.52 | [`0xf8a8b0…`](https://basescan.org/tx/0xf8a8b07da36354dcb996b1fde2d892c6a2bbc731a045a4572730d0353b403377) |
| The first rebalance on mainnet, sent by Nest's server through the seat: 0.00018689 ANTc (over target) sold for $0.021056, and $0.020950 of it bought 0.00016814 NVDAc (under target), all in the same transaction | [`0x176838…`](https://basescan.org/tx/0x17683856156a7824deb1afbd9491f075c152cff0fc449c39b1c5777bfaf5c257) |

Bankr's transaction carries Nest's builder code and, after it, Bankr's own.

### Contracts and accounts

| Contract or account | Address |
|---|---|
| StockRouter (block 67583435) | [`0xac124f448e135DC460ffa08aA8b3C68E7b093c55`](https://basescan.org/address/0xac124f448e135DC460ffa08aA8b3C68E7b093c55) |
| PrivatePool (block 67619582) | [`0x2C77d453E3ac7E2879b18e76D14c7D92A875d34b`](https://basescan.org/address/0x2C77d453E3ac7E2879b18e76D14c7D92A875d34b) |
| PlonkVerifier | [`0xBC27a1ce92ccae173434595889d4809ce77C1860`](https://basescan.org/address/0xBC27a1ce92ccae173434595889d4809ce77C1860) |
| PoseidonT3, PoseidonT4 | [`0x678aebe389daa12b3e4c7413711cf6db0118efe9`](https://basescan.org/address/0x678aebe389daa12b3e4c7413711cf6db0118efe9), [`0x119c7e6fbfeb35388f3ef4783ec54d173ad4a786`](https://basescan.org/address/0x119c7e6fbfeb35388f3ef4783ec54d173ad4a786) |
| NestRebalancer (block 67736475) | [`0xe91D5807CB4a691bA91e56e05332c26649E1BC7b`](https://basescan.org/address/0xe91D5807CB4a691bA91e56e05332c26649E1BC7b) |
| NestAgents, the router's operator (block 68713522) | [`0x9d1176C6540368dae24a37d651F5fA19D5660Ce7`](https://basescan.org/address/0x9d1176C6540368dae24a37d651F5fA19D5660Ce7) |
| NestSeller (block 68811992) | [`0xC629c00487BaC0B7D33C65846d1f1Bf9111835b3`](https://basescan.org/address/0xC629c00487BaC0B7D33C65846d1f1Bf9111835b3) |
| Owner (a separate key; the contract refuses one key as both) | [`0xf2544678Fc5449b5Bd4E69A7419E1aD2d205CEe6`](https://basescan.org/address/0xf2544678Fc5449b5Bd4E69A7419E1aD2d205CEe6) |
| Server key (sends buys and sales through NestAgents and NestSeller, pays the gas) | [`0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4`](https://basescan.org/address/0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4) |
| Payout worker's gas wallet | [`0x6C1947c0651941CeB3beA52c625Bd6219bdF2492`](https://basescan.org/address/0x6C1947c0651941CeB3beA52c625Bd6219bdF2492) |
| Coinbase SpendPermissionManager | [`0xf85210B21cC50302F477BA56686d2019dC9b67Ad`](https://basescan.org/address/0xf85210B21cC50302F477BA56686d2019dC9b67Ad) |

Deploying the router and allowlisting its 11 pools cost 0.0000269 ETH; the rebalancer 0.00002 ETH. `node contracts/script/check-pool.mjs` and `check-rebalancer.mjs` confirm the deployed code equals this repository's build byte for byte.

### Not proven yet

- Much outside use. Three outside wallets have saved a rule and two have been bought for, $0.52 in all, both funded by sign-up eggs; neither has paid in again yet. Every transaction listed above is the team's.
- Rebalancing on a schedule, unattended: one rebalance has run on mainnet, and it is tiny.
- The builder code showing as credited on Base's dashboard, and which code Base credits for a transaction that carries two.

**Try it without a wallet.** On the home page, set a rule and press **Try it on Base**. One payment runs through Nest's contract on Base's live state (`eth_simulateV1`: the real Aerodrome pools, Coinbase stock tokens and Chainlink feeds at that block) and the page shows the tokens it buys, the price paid and the Chainlink price beside it. Nothing is sent or saved. Signed in, it starts from what your wallet already holds, so it shows where your next payment goes.

## How it works

1. **Sign in with a passkey.** This makes a Base Account: a smart wallet you own, with no seed phrase.
2. **Set your rule.** Drag the split between kept and invested, pick stocks or an index (AI, Big tech, Frontier), weight them, pick a weekly limit. A mix can be shared as a link that fills someone else's rule.
3. **Sign once.** You sign a Coinbase spend permission: Nest's router may take up to your weekly limit in USDC, and only to buy the stocks you picked. Your whole rule is part of what you sign: the picks, the split and the weights. The server reads the rule back out of the signed permission, so nobody can save a different one against your signature.
4. **Get paid.** Send USDC on Base to your address from an exchange, a client or yourself, or share a pay link (`/pay/<address>`): a client with a Base Account pays it in one tap, with Nest's builder code attached. Or give each client a private link (below).
5. **It invests.** Within a minute (or once Base has settled the payment, if your rule asks to wait) the operator sees the payment, takes the invest share through the permission, gives it to the stocks furthest below their target weight, buys on Aerodrome and sends the stock to your wallet with a memo. The rest stays as USDC, untouched.
6. **Turn it off any time, at no cost.** You sign a short message (no transaction, no network fee). Nest stops at once and its operator cancels the permission on chain through the router. You can also revoke it yourself, straight on Coinbase's permission manager, without Nest.

## Private pay links

A client can pay a link that never shows the freelancer's wallet. Each link is its own payment address. A sweep moves what lands there into a pool as fixed-size notes ($5 to $100, and down to a cent for a small first payment), and Nest's payout worker pays each note to the wallet with a zero-knowledge proof (PLONK, on the PSE powers of tau, a 20-level Poseidon Merkle tree), at a shared daily time with a random hold of up to a week, or the same day if the link asks. No transfer goes straight from the client to the wallet. The pool has no owner over funds: no upgrade, no rescue. A recovery file the user saves pays every note out without Nest. The wallet then invests the payout by its rule like any other payment. The app shows each link's payments, and works out in the browser what has been paid out, from the link's secret, so Nest's server never answers that for anyone.

How private it is depends on how many people use the pool. In a simulation, with one user a payout's payment is identified every time; with 100 users and the hold-back, about 1 time in 100.

## Indexes and rebalancing

- **Indexes:** AI, Big tech and Frontier, at equal weight, each member with a Chainlink feed and a deep Aerodrome pool. Follow one in a tap; it fills the rule.
- **Rebalancing with new pay (live):** every payment buys the stocks furthest below the rule's target first, so the mix drifts back without selling. Your stocks shows each stock's share against target and where the next payments go.
- **Rebalancing with sales (deployed 8 Dec, first mainnet run 11 Dec, [`0x176838…`](https://basescan.org/tx/0x17683856156a7824deb1afbd9491f075c152cff0fc449c39b1c5777bfaf5c257)):** `NestRebalancer` sells some of a stock that is over target and, in the same transaction, buys stocks of the user's own signed mix with at least 99% of the proceeds, all delivered to the user's wallet. Valued at Chainlink prices, the sold stock must start over its target and each bought stock under its own, none may cross its target, and the wallet must end closer to its signed weights: it can only move a user toward their own mix, never to cash or away from it. It works under a weekly sell limit the user signs per stock, at no worse than 3% from a Chainlink price updated in the last 6 hours. It has no owner; pools, feeds, operator and pause come from the router. In the app, Your stocks → "N points off your mix" → Allow selling signs one weekly limit per held stock (a quarter of it, 90 days); the operator then rebalances at most once a week, or when you press Rebalance now, and pays the gas. Stop selling cancels the limits on chain.

## Agent seats: a wallet you can hand to an agent

`NestAgents` is the router's operator. It passes on Nest's own buys, rebalances and turn-offs, and it lets a wallet give an outside agent a seat: `setAgent(agent, rights)`, where rights are invest, rebalance, both, or 0 to remove. In the app that is the Bankr button: paste your Bankr wallet's Base address, approve, done. Remove is one tap.

An agent in a seat calls the same router with the wallet's own permission, so the chain holds it to what the router enforces: stock only back to that wallet, only its picks, its weekly limit (shared with Nest's own buys) and the Chainlink floor. It pays only its own gas. It is not held to the rest of the rule, which only Nest's server follows: the weights, the share kept as cash, and investing only when pay arrives. Its memos are hashed with the wallet and the agent, so it can never use up a memo Nest needs for a payment. Nest's server key is refused if it is ever the router's owner. Activity shows an agent's buys as Invested, with the agent's logo.

With the Nest skill installed, a Bankr user says "invest $2 of my Nest's USDC from your seat" and `scripts/seat.mjs` plans the buy from the wallet's live rule, rehearses it on Base and hands Bankr one transaction.

## Selling back to USDC

Open a stock under Your stocks, choose 25%, Half or All, and press Sell. Nest prices the sale on live Base, and your wallet signs a one-time order: a spend permission for `NestSeller` covering exactly those shares, with the least USDC you accept, paid only to your wallet, good for an hour. Signing costs nothing. Nest's operator sends it and pays the gas: in one transaction `NestSeller` approves the order with your signature, sells on the router's pool and sends every USDC to your wallet. It refuses less than your signed minimum or the Chainlink floor (3% under a fresh price, 8% when markets are closed), an order run twice, an expired order and a borrowed signature. It has no owner. Since 11 Dec sale proceeds are not treated as pay (the first two sales were, and their USDC was reinvested), and Activity lists each sale.

## Telegram and Bankr

- **Telegram:** in the app, Connect Telegram signs a free message and opens [@nest_base_bot](https://t.me/nest_base_bot). From then on the bot says when a payment lands, what it bought (with the transaction), and when a buy or a rebalance did not go through. `/balance` and `/status` answer from Base. Disconnect is another free signature.
- **Bankr:** the [Nest skill](https://github.com/Timidan/nest-skill) (also in `skills/nest/`) gives a Bankr agent Nest's engine: invest a sum or a share of every payment into an index, rebalance by selling what is over and buying what is under, read a Nest wallet's live rule straight from Base, pay a Nest link. In the app, "Copy Bankr line" gives the one line that installs the skill and connects it to your Nest. Its scripts have no dependencies, rehearse every transaction on live Base at the exact gas limit they hand over, set each swap's floor from Chainlink and the rehearsed price, and append Nest's builder code.

## What Nest uses from Base and Coinbase

| Piece | What it does here |
|---|---|
| Coinbase tokenized stocks | The stocks bought. Delivered with `transferWithMemo` so each buy is traceable to the payment that caused it. |
| Base Account (passkey smart wallet) | Sign-in and self-custody. `@base-org/account`. |
| Spend permissions (`SpendPermissionManager`) | The weekly limit the user signs. The router can never take more. |
| Builder Codes (ERC-8021) | `bc_q71lm5s5` is appended to every transaction Nest's operator sends (approving a permission, each buy, sale, revoke and rebalance), to pay-link payments, and to the Bankr skill's buys. The private pool's payouts do not carry it. |
| Base Pay (`pay()`) | Pay links: a client pays USDC into a Nest account from their own Base Account. |
| Aerodrome Slipstream | Where the stock is bought: each stock's deepest USDC pool, taken from the pool factory. |
| Chainlink stock price feeds | The price floor inside the contracts. |

## What keeps users safe

### What the contract enforces, even with a stolen operator key

The server key that submits buys (the operator) is the weakest point, so the contract assumes it can be stolen. `contracts/src/StockRouter.sol`:

- **It cannot choose where stock goes.** Stock is always sent to the account that signed the permission.
- **It cannot buy a stock you did not pick.** Your picks are signed into the permission; anything else reverts (`NotPicked`).
- **It cannot overpay.** Every buy must return at least 97% of the tokens the stock's Chainlink price implies (so it pays at most about 3.1% over that price), or 92% when the feed is more than six hours old (about 8.7% over), and nothing at all on a feed older than four days. The minimum is rounded up to a whole stock unit, so a buy too small to price fairly is refused, and so is a buy the pool cannot fill in full.
- **It cannot exceed the weekly limit you signed.** Coinbase's `SpendPermissionManager` enforces it for each permission. That limit is per permission and per fixed seven-day period counted from when the permission starts: a stolen key could spend one period's limit just before it resets and the next just after, and an older permission not yet revoked counts separately. The stricter rule (at most your limit in any seven days, across every permission) is kept by Nest's own operator.
- **It cannot reuse a payment id.** The router refuses a payment id it has already used (`AlreadyInvested`). Nest's own operator derives each id from the payment itself, so it invests a payment once, with one rare exception when Base reorders its newest blocks (see below). The router cannot see payments, though: a stolen key could make up new ids, and is limited by your allowance, not by what you were paid.
- **It cannot use a permission that has been revoked.** You can revoke yours directly on Coinbase's permission manager at any time, without Nest.
- **It cannot change the rules.** Pools are allowlisted by a separate owner key, only if the Slipstream factory made them and they pair USDC with a Coinbase stock token. The owner can pause everything. The owner and the operator can never be the same key: the contract refuses it at deployment, when the operator is changed and when ownership is handed over. That owner key is trusted: it names each pool's price feed and the operator, so a stolen owner key could point a pool at a false feed. It can be handed to another key (a multisig, say) in two steps.

A stolen key could still do this much: turn USDC in your wallet into the stocks you picked, up to your weekly limit, at a price within the band above, ignoring your split and weights. By pushing the pool's price up first and selling straight after, the thief keeps the overpayment: up to about 3.1% of each buy, or 8.7% when the feed is more than six hours old. It could also cancel permissions. It cannot send your USDC or your stock anywhere but your own wallet.

Known limit: the floor is measured against the feed's last price. The feeds run five days a week and hold the last close over weekends and holidays, so if a stock has really fallen since then, a stolen operator key could still buy it at up to 8.7% above that old price. The loss is capped by each user's allowance. The floor also assumes one USDC is worth one dollar. Only the 11 stocks with a Chainlink feed can be bought: NVDA, GOOGL, AMZN, META, SPCX, ANT, SNDK, MSTR, AAPL, TSLA, MSFT.

### What NestAgents and NestSeller add

- **An agent can act only for a wallet that seated it**, only with the rights it was given, and only through the router or rebalancer's own checks above. The wallet removes it with one call.
- **A sale goes only to the wallet that signed it**, for exactly the shares signed, at no less than the signed minimum or the Chainlink floor, once. An order is approved and carried out in the same transaction, so it is never approved on chain ahead of its sale for anyone to trade around.
- Known limit: an agent is not held to the weights or the cash share, and while markets are closed it may buy at up to about 8.7% over the last Chainlink price, like the operator.

### What Nest's own operator does (a thief would not)

- **It follows your split and weights**, which are part of what you sign.
- **It cancels a permission you ended.** When you turn off or change your rule, the operator revokes the old permission on chain through the router and pays the fee.
- **It does not first send a buy after you turn off.** A buy that was already on its way when you turned off can still complete, and the app says so.
- **It counts the week across rule changes.** At most your limit in any seven days, across every permission you have had.
- **It takes a new sign-up only while it can serve it.** A new rule is accepted only while the operator's ETH covers approving and later cancelling every permission it holds.
- **It can wait for Base to settle a payment, if you ask.** A switch in your rule makes the operator wait until Base's safe block holds the payment before buying, which closes the rare case where a reorder makes the same payment look new.
- **It settles on what the chain says.** Whether a permission is approved or revoked, and whether a payment was invested, are read from Base, never inferred from a transaction it sent. It sends one transaction at a time.

## Evidence

Coinbase's stock tokens are built into Base's node, so a local fork cannot run them. The buy and sale paths are tested with `eth_simulateV1` against live Base mainnet state instead.

| Check | Command | Result |
|---|---|---|
| Buy $5 of NVDAc through a real smart wallet and permission, builder code attached; an empty buy and a buy too small to return a token are refused | `node contracts/script/simulate.mjs` | pass (5–6 Dec) |
| The same payment's buy sent a second time is refused (`AlreadyInvested`) | same | pass |
| Over the weekly limit, a stock not picked, and a price 20% off the feed are each refused with the right error | same | pass |
| Buy $1 of each of the 11 stocks | `node contracts/script/simulate.mjs --all` | pass |
| Turning off: relayed through the router, and sent from the user's own wallet; the next buy is refused either way | `node contracts/script/simulate.mjs` | pass |
| Allowance, pause, fake pool, two-step ownership with owner and operator kept apart, the rounded-up price floor, on a Base fork | `cd contracts && forge test` | 5 pass |
| Private pool: notes, proofs, ceiling, pause, a small first payment, leftover cents, real USDC on a fork | `cd contracts && forge test` | 10 pass |
| The real operator restarted at every tick: a first payment, a buy recorded and never sent, a buy in the mempool at restart, a dropped transaction, turn-off mid-buy, a stuck transaction. Never bought twice, never sent after a turn-off | `node contracts/script/recover.mjs` on a local chain | 23 checks pass |
| The operator, keyless, against live Base for an account that asked to wait for settlement | `node contracts/script/settled.mjs` | 5 checks pass |
| Private pay end to end: a client pays a link, the real payout worker sweeps and pays every note with real proofs, recovery with Nest offline, the operator invests the payout | `node contracts/script/private-e2e.mjs`, `private-invest-e2e.mjs` on a local chain | pass |
| Rebalancing end to end: limits reserved before the wallet signs, the real operator approves, plans, sends one rebalance, survives a restart, never sends twice | `node contracts/script/rebalance-e2e.mjs` on a local chain | 27 checks pass |
| NestRebalancer against the deployed router on live state: a real smart wallet sells NVDAc and buys MSFTc with 99.5% of it; every misuse tried (a stranger, a repeat, a stock outside the mix, keeping cash, overspending, crossing a target, a stale or false price, a disallowed pool, after a turn-off) refused with its exact error | `node contracts/script/simulate-rebalancer.mjs` | pass (8 Dec) |
| NestAgents against the deployed router on live state: the switch-over, the server buying through the seat with its builder code, an agent refused, seated, then buying with the skill's own calldata; another wallet, a missing right, a revoke, removal, server-key rotation and a server key that becomes owner all refused or handled | `node contracts/script/simulate-agents.mjs` | 36 checks pass (10 Dec) |
| A real rebalance and turn-off sent through the seat | `VIA_SEAT=1 node contracts/script/simulate-rebalancer.mjs` | pass |
| NestSeller on live state: a wallet-signed order approved and sold in one call; a repeat, a price under the signed minimum or the Chainlink floor, a wrong pool, an expired order, a borrowed signature, a paused router all refused; the contract keeps nothing | `node contracts/script/simulate-seller.mjs` | 43 checks pass (11 Dec) |
| Telegram bot against a local stand-in of the Bot API: linking, each kind of message, `/balance`, `/status`, unlinking | `node contracts/script/telegram-e2e.mjs` | 15 checks pass |
| The deployed pool, rebalancer, NestAgents and NestSeller equal this repository's build byte for byte | `node contracts/script/check-pool.mjs`, `check-rebalancer.mjs`; NestAgents and NestSeller compared with immutables masked | pass |
| Every mainnet contract's source published | `bash contracts/script/verify-all.sh sourcify`, `… etherscan` | all seven verified on Sourcify and Basescan (9 Dec) |
| Rule and engine maths: split, weights, weekly limit, price bands, invest, rebalance and sale plans | `pnpm test` | 14 pass |
| A rehearsal of any rule from the app on live state | the **Try it on Base** button (`POST /api/rehearse`) | pass |

## Run it yourself

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

`/` is the landing page (the rule you can try, usage, indexes, Bankr), `/app` the app (without a wallet it asks you to connect), `/pay/<address>` a pay page, `/terms` the terms and what is stored, `/design` the component gallery (local development only; production returns 404). The operator runs with `node src/lib/operator.ts`; without `OPERATOR_KEY` it is a dry run that records and plans payments and sends nothing. The payout worker is `src/lib/payout.ts` and the Telegram bot `src/lib/telegram.ts`.

Going live is in [DEPLOY.md](DEPLOY.md), in order: rehearse, deploy the router with the owner's key (kept in Foundry's keystore, and different from the operator's), check it on Base, run one real payment, then host with Docker Compose (`compose.yaml`: web, operator, payout and Telegram).

## What is in this repo

| Path | What |
|---|---|
| `contracts/src/StockRouter.sol` | The router |
| `contracts/src/PrivatePool.sol`, `contracts/zk/` | The private pay pool and its withdrawal circuit |
| `contracts/src/NestRebalancer.sol` | Sells over-target stock and buys the user's own mix in one transaction |
| `contracts/src/NestAgents.sol` | The router's operator: Nest's server, and the agents a wallet seats |
| `contracts/src/NestSeller.sol` | Carries out a wallet's signed one-time sell order |
| `contracts/script/` | Deploy scripts, the pool finder, mainnet-state simulations, end-to-end checks |
| `src/lib/operator.ts` | Watches payments, plans by rule, rehearses, buys; rebalances under sell limits; carries out sell orders; records agents' buys |
| `src/lib/payout.ts`, `src/lib/recover.ts` | The private payout worker, and recovery without Nest |
| `src/lib/telegram.ts` | The Telegram bot |
| `src/lib/rules.ts`, `src/lib/indexes.ts` | How a payment is split; the indexes |
| `skills/nest/` | The Nest skill for Bankr, and the engine (`scripts/lib/engine.mjs`) the app also uses |
| `src/app/` | The app, pay pages, terms and the API routes |
| `docs/` | The pictures in this README |

## Limits

- Not available to US persons. Sign-up needs your statement that you are not one, and visitors from the US are refused.
- Stock tokens are issued by Coinbase and follow the share price. Holding them through Nest gives no shareholder rights. Nest is independent of Coinbase, Base and the companies whose stock the tokens follow.
- Nest is unaudited hackathon software. The default weekly limit is $20 for that reason.
- Private pay links prove withdrawals with PLONK on the BN254 curve, the only pairing curve with an EVM verifier ready to use. On 6 December 2026 the Ethereum Foundation advised that BN254 should now be treated as insecure. Someone able to break it could forge a withdrawal proof and take USDC that is waiting in the pool. The pool's fixed `ceiling` caps that at $500, and the pauser can stop new sweeps while withdrawals stay open. The fix is to move the circuit and verifier to BLS12-381, which needs a new circuit, Poseidon constants for that field and a new verifier contract. That is not done.
- This is not investment advice. You choose the stocks and the split.

## Hackathon

Built for Base's Stocks Maxxing season, Programmable Stock Markets track. Builder code `bc_q71lm5s5`.

## License

[MIT](LICENSE)
