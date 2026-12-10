# Going live on Base

The order matters: deploy, check, run it on your own machine against Base with one real payment, and only then host it.
Two keys are involved and they must be different. Neither is ever typed into a file in this repo, a chat or an editor.
Run every step that shows or takes a key (`cast wallet import`, `cast wallet new`, `read -rs`) in your own terminal window, not in a terminal panel an assistant can read.

| Key | What it can do | Where it lives |
|---|---|---|
| Owner | Deploys the router, allows pools and names each pool's price feed, pauses, changes the operator | Foundry's keystore on your machine |
| Operator | Sends buys, approvals and revokes. Cannot change pools, lift a pause or send stock anywhere but the user's wallet | The operator process's environment, loaded with `read -rs` |

The owner key is the one to guard. Whoever holds it can point a pool at a false price feed and name their own operator, and then take up to every user's remaining weekly limit. It can be moved to a safer key later, in two steps (below).

## 0. Before you start

- An RPC URL for Base of your own that supports `eth_simulateV1`. The public one in `.env.example` works for a trial but refuses some requests under load. The check in step 1 tells you whether yours supports it.
- The owner wallet holds about 0.0005 ETH on Base. The deploy is 12 transactions and cost 0.00006 ETH in the rehearsal on 7 Dec 2026.
- The operator wallet holds about 0.002 ETH on Base. A buy costs about 0.000005 ETH; below 0.0002 ETH the operator stops buying and keeps the rest for revokes.

```bash
cast wallet import nest-owner --interactive
```

Make the operator key in your own terminal, write down its address, and keep the key for step 4:

```bash
cast wallet new
```

## 1. Rehearse (no key, nothing sent)

```bash
export BASE_RPC_URL=<your Base RPC URL>
```

```bash
(cd contracts && forge test)
```

Rebuild the pool list from Base while the US market is open. It stops, and writes nothing, if a stock's token is not 8 decimals, its feed does not name it, or its pool is more than 5% from its feed:

```bash
node contracts/script/pools.mjs
```

```bash
node contracts/script/simulate.mjs --all
```

```bash
(cd contracts && OPERATOR=<operator address> forge script script/Deploy.s.sol --fork-url $BASE_RPC_URL --sender <owner address>)
```

The simulation must end in `PASS` and the script in `pools allowed 11`. If the simulation fails on `eth_simulateV1`, the RPC does not support it: use another.

## 2. Deploy

```bash
(cd contracts && OPERATOR=<operator address> forge script script/Deploy.s.sol --rpc-url $BASE_RPC_URL --account nest-owner --broadcast)
```

It prints the router's address. The script stops if it is not talking to Base, if the operator address is empty, or if the owner and the operator are the same key, and it reads back every pool and price feed it set.

## 3. Check what is on Base

```bash
export ROUTER=<router address>
```

```bash
cast call $ROUTER "owner()(address)" --rpc-url $BASE_RPC_URL
```

```bash
cast call $ROUTER "operator()(address)" --rpc-url $BASE_RPC_URL
```

```bash
cast call $ROUTER "paused()(bool)" --rpc-url $BASE_RPC_URL
```

Owner and operator must be the two addresses you chose, and `paused` must be `false`. Then read back every pool and its price feed from Base itself (the script's own read-back only shows its rehearsal, not what was mined). Each line must print `true` and the feed listed for that stock in `contracts/script/pools.json`:

```bash
jq -r '.[] | "\(.ticker) \(.pool) \(.feed)"' contracts/script/pools.json | while read t p f; do echo "$t $(cast call $ROUTER "allowedPool(address)(bool)" $p --rpc-url $BASE_RPC_URL) $(cast call $ROUTER "feedOf(address)(address)" $p --rpc-url $BASE_RPC_URL) expected $f"; done
```

Then publish the source so anyone can read it on Basescan (needs your Etherscan API key in `ETHERSCAN_API_KEY`):

```bash
(cd contracts && forge verify-contract $ROUTER src/StockRouter.sol:StockRouter --chain base --watch --constructor-args $(cast abi-encode "constructor(address,address,address,address)" 0xf85210B21cC50302F477BA56686d2019dC9b67Ad 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 0x9CB220581b91b0C83223012FE69688b92aD07a76 <operator address>))
```

## 4. Run it on your own machine, against Base

Put these in `.env.local` (none is secret). `DATABASE_FILE` starts a new, empty database beside the development one, so nothing from development is counted; `data/` is never committed or copied into the image.

```
DATABASE_FILE=data/mainnet.db
NEXT_PUBLIC_BUILDER_CODE=bc_q71lm5s5
NEXT_PUBLIC_ROUTER=<router address>
OPERATOR_ADDRESS=<operator address>
BASE_RPC_URL=<your Base RPC URL>
TEAM_ACCOUNTS=
```

Start the site:

```bash
pnpm dev -p 3210
```

In a second terminal, start the operator. `read -rs` takes the key without showing it or saving it to your shell history:

```bash
read -rs OPERATOR_KEY && export OPERATOR_KEY && node --env-file=.env.local src/lib/operator.ts
```

## 5. One real payment

1. Open http://localhost:3210 and sign in with your passkey. Copy your Nest address.
2. Put that address in `TEAM_ACCOUNTS` in `.env.local` and restart both processes. Your own wallet is then counted apart from outside users on `/proof`. This is a hackathon rule: traction must not include your own testing.
3. Set a rule with the $20 weekly limit and one or two stocks, and sign it.
4. Send a small amount of USDC on Base to your Nest address (the Add money panel shows the least that buys).
5. Watch Activity: landed, split, buying, stock in your wallet. Open the buy on Basescan and check the stock arrived in your wallet.
6. Turn the rule off, and check Activity and `/proof` once the revoke has landed.
7. Check dashboard.base.org to see whether the buy was credited to the builder code. This has never been seen working: it is the first thing to learn from the first real buy.

If anything looks wrong, stop the operator (Ctrl-C): nothing more is bought. The owner can also halt every buy on chain:

```bash
cast send $ROUTER "setPaused(bool)" true --account nest-owner --rpc-url $BASE_RPC_URL
```

## Moving the owner to another key

For example to a multisig. The current owner names the next one; nothing changes until that address accepts:

```bash
cast send $ROUTER "transferOwnership(address)" <next owner> --account nest-owner --rpc-url $BASE_RPC_URL
```

Then, from the next owner (for a multisig, as a transaction it signs):

```bash
cast send $ROUTER "acceptOwnership()" --account <next owner's key> --rpc-url $BASE_RPC_URL
```

Check it with `cast call $ROUTER "owner()(address)" --rpc-url $BASE_RPC_URL`.

## Agent seats (NestAgents)

A Nest wallet can approve an outside agent (a Bankr wallet first) to buy its picks with its own USDC, up to its weekly limit and never under the Chainlink floor; the stock always lands in the Nest wallet. NestAgents becomes the router's operator and forwards calls from Nest's server and from approved agents. The router and rebalancer do not change.

1. Rehearse on live Base state (no key, nothing sent): `(cd contracts && forge build) && node contracts/script/simulate-agents.mjs` (all 36 steps must pass) and `VIA_SEAT=1 node contracts/script/simulate-rebalancer.mjs` (PASS).
2. Deploy (any key pays the gas; it takes the router's current operator as its server key). Note the address and block it prints:

```bash
(cd contracts && forge script script/DeployAgents.s.sol --rpc-url base --account nest-owner --broadcast)
```

3. Stop every operator that holds the server key (your terminal, and any host you started one on), with nothing of its own in flight. A server whose calls the router refuses keeps payments waiting rather than skipping them, but one running the wrong way round still wastes your sends. In `.env.local` set `NEXT_PUBLIC_AGENTS=<address>` and `NEXT_PUBLIC_AGENTS_FROM_BLOCK=<block>`. Regenerate the skill's markets and publish the skill folder to github.com/Timidan/nest-skill:

```bash
set -a && . ./.env.local && set +a && node contracts/script/skill-markets.ts
```

4. Switch the router's operator to the seat (the owner key). From here the server's direct calls are refused, so restart the operator and rebuild the app right after:

```bash
(cd contracts && cast send 0xac124f448e135DC460ffa08aA8b3C68E7b093c55 "setOperator(address)" <NestAgents address> --account nest-owner --rpc-url base)
```

5. Check: `(cd contracts && cast call 0xac124f448e135DC460ffa08aA8b3C68E7b093c55 "operator()(address)" --rpc-url base)` prints the seat; the next buy of a real payment goes through it.

**Undo:** `(cd contracts && cast send 0xac124f448e135DC460ffa08aA8b3C68E7b093c55 "setOperator(address)" 0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4 --account nest-owner --rpc-url base)`, remove `NEXT_PUBLIC_AGENTS` from `.env.local`, restart the operator and rebuild. Approved agents stop at once.

**The demo (Bankr as the first agent):**
1. In the Nest app, on the Bankr card, paste your Bankr wallet's Base address and press **Approve to invest** (one passkey prompt).
2. The Nest wallet needs USDC and room left in its weekly limit.
3. To your Bankr agent: "invest $2 of my Nest's USDC from your seat". It runs `seat.mjs`, asks one question naming both wallets, and sends one transaction from the Bankr wallet ("arbitrary contract calls" on). The stock lands in the Nest wallet; the Bankr wallet pays only the gas.
4. **Remove** on the same card ends it.

## 6. Hosting

Only after step 5 has worked.

- **Put the site behind a host that tells it the visitor's country.** US visitors are refused from the header named in `COUNTRY_HEADER` (Cloudflare's `cf-ipcountry` by default). Without that header nobody is refused and only the not-a-US-person statement stands. The hackathon's rule is "projects that enable trading for US users are not eligible", so do not host without it.
- `NEXT_PUBLIC_*` values are fixed when the image is built: rebuild after any change to them.
- On the server: `.env` from `.env.example`, then the operator's key into `operator.env` (below), then `docker compose up -d --build`. `pnpm build` passes (8 Dec); the Docker image itself is first built on the server.
- Four services share `data/`: `web`, `operator`, `payout` and `telegram`. `telegram.env` (the bot token) must exist or compose will not start. Only one bot may poll at a time, and only one operator and one payout worker may run against the same accounts: stop the copies on your own machine before the server's start.

Moving from your machine to LuxVPS (`nest.timidan.xyz`), in this order:

1. Cloudflare: a proxied A record `nest` → the server's address. Create it before anything looks the name up.
2. Code to `~/nest` on the server (rsync of this folder, the `.dockerignore` list left out). Add the `nest.timidan.xyz` block to `~/edge/Caddyfile` the way `ridge.timidan.xyz` is written (`reverse_proxy nest-web:3000`), editing the file in place, then reload the edge.
3. Stop the operator, payout worker and bot on your machine. Copy `data/mainnet.db` (after the stop, so the WAL is folded in), `.env.local` as `.env`, `payout.env` and `telegram.env` to `~/nest`. Write `operator.env` there with `read -rs` (below).
4. `docker compose up -d --build`, then check `https://nest.timidan.xyz`, `docker compose logs operator payout telegram`, and `/status` in Telegram.
- Keep `data/` backed up: it holds every rule and signed permission.

```bash
read -rs K && printf 'OPERATOR_KEY=%s\n' "$K" > operator.env && chmod 600 operator.env && unset K
```

## 7. Private pay links (optional)

Each client gets their own payment address. A zero-knowledge pool passes the money to the user's Nest wallet with no on-chain link between the two, and the operator invests it as usual. The pool has no owner over funds: no upgrade, no rescue; the deployer can only pause new sweeps. Read `docs/goals/private-pay/PLAN.md` for what it does and does not hide.

1. Build the circuit and its verifier from pinned inputs (circom 2.2.3 in `.tools/bin`, `contracts/zk/ptau/ppot_0080_15.ptau` from the PSE perpetual powers of tau). Then check the hashes agree and run the tests:

```bash
contracts/zk/build.sh && node contracts/zk/hashcheck.mjs && node contracts/zk/fixture.mjs && (cd contracts && forge test)
```

2. Deploy the pool with a small ceiling (the most USDC it may hold at once, in dollars). It prints the pool, the box code hash and the block:

```bash
(cd contracts && CEILING=500 forge script script/DeployPool.s.sol --rpc-url $BASE_RPC_URL --account nest-owner --broadcast)
```

Before any money goes in, check what Base now holds against this repo's reviewed build: the verifier and both Poseidon libraries byte for byte, the pool byte for byte apart from its settings, and the settings themselves. Every line must say `ok`:

```bash
BASE_RPC_URL=$BASE_RPC_URL POOL=<pool address> CEILING=500 PAUSER=<your owner address> node contracts/script/check-pool.mjs
```

The ceiling bounds only the notes inside the pool; money still waiting in payment boxes is outside it. For the first run use only team money and keep the team's total (boxes plus notes) under the ceiling.

3. Put `NEXT_PUBLIC_PRIVATE_POOL`, `NEXT_PUBLIC_BOX_CODE_HASH` and `POOL_FROM_BLOCK` in `.env`. Make the box key on the server; this writes the private half straight into `payout.env` and prints only the public half, which goes in `.env` as `NEXT_PUBLIC_BOX_KEY`:

```bash
umask 077 && openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out box.pem && printf 'BOX_PRIVATE_KEY=%s\n' "$(openssl pkey -in box.pem -outform DER | base64 -w0)" >> payout.env && openssl pkey -in box.pem -pubout -outform DER | base64 -w0 && shred -u box.pem
```

4. Give the payout worker its own small gas key (a fresh key with a little ETH, never the owner's or the operator's):

```bash
read -rs K && printf 'PAYOUT_KEY=%s\n' "$K" >> payout.env && chmod 600 payout.env && unset K
```

5. Rebuild and start: `docker compose up -d --build`. The `payout` service logs each sweep and payout. Back up `payout.env`: without `BOX_PRIVATE_KEY` the worker cannot open any link, and only the users' own recovery files can then move their money (`node src/lib/recover.ts <file>`).

6. First, run the worker once against Base without `PAYOUT_KEY` (a dry run: it reads the pool, opens boxes and logs what it would do, and sends nothing), then make the first team link in the app and, before paying it anything, check its saved recovery file really opens it. Without `RECOVER_KEY` recovery only reports; it must say `0 notes for this link` with no error:

```bash
POOL_FROM_BLOCK=<deploy block> node src/lib/recover.ts nest-private-link-<client>.json
```

Only then pay it a few dollars of team money, and keep the team's total across boxes and notes under the ceiling.
