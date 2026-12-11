#!/usr/bin/env bash
# Publishes the source of every contract Nest deployed on Base mainnet, from this repo's build, so anyone can read what
# runs. Addresses and constructor arguments are the ones in contracts/broadcast (the mainnet runs).
#   Sourcify, no key (Blockscout shows these too):  bash contracts/script/verify-all.sh sourcify
#   Basescan, with your Etherscan API key (typed in your own terminal, never saved in a file):
#     read -rs ETHERSCAN_API_KEY && export ETHERSCAN_API_KEY && bash contracts/script/verify-all.sh etherscan
set -uo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  sourcify) FLAGS=(--verifier sourcify) ;;
  etherscan) FLAGS=(--verifier etherscan --retries 20 --delay 30 --etherscan-api-key "${ETHERSCAN_API_KEY:?run read -rs ETHERSCAN_API_KEY && export ETHERSCAN_API_KEY first}") ;; # Etherscan queues verifications for minutes
  *) echo "usage: verify-all.sh sourcify|etherscan" >&2; exit 2 ;;
esac

USDC=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 SPM=0xf85210B21cC50302F477BA56686d2019dC9b67Ad
ROUTER=0xac124f448e135DC460ffa08aA8b3C68E7b093c55 VERIFIER=0xBC27a1ce92ccae173434595889d4809ce77C1860
T3=0x678AEbE389daa12b3e4C7413711cF6db0118eFE9 T4=0x119c7E6fBFEB35388f3EF4783eC54D173Ad4A786
LIBS=(--libraries "src/poseidon/PoseidonT3.sol:PoseidonT3:$T3" --libraries "src/poseidon/PoseidonT4.sol:PoseidonT4:$T4")
failed=0
v() { # address, contract, extra flags
  echo "== $2 at $1"
  forge verify-contract --chain 8453 "${FLAGS[@]}" --watch "$@" || { echo "!! $2 not verified"; failed=1; }
}

v "$T3" src/poseidon/PoseidonT3.sol:PoseidonT3
v "$T4" src/poseidon/PoseidonT4.sol:PoseidonT4
v "$VERIFIER" src/PlonkVerifier.sol:PlonkVerifier
v 0x2C77d453E3ac7E2879b18e76D14c7D92A875d34b src/PrivatePool.sol:PrivatePool "${LIBS[@]}" \
  --constructor-args "$(cast abi-encode 'c(address,address,uint256,address)' $USDC $VERIFIER 500000000 0xf2544678Fc5449b5Bd4E69A7419E1aD2d205CEe6)"
# One payment box, made by the pool; every other box has the same code, so explorers match them to this one.
v 0x0D07997A5789d7B92A5be6EbF8d7098A04195BEF src/PrivatePool.sol:PayBox "${LIBS[@]}"
v "$ROUTER" src/StockRouter.sol:StockRouter \
  --constructor-args "$(cast abi-encode 'c(address,address,address,address)' $SPM $USDC 0x9CB220581b91b0C83223012FE69688b92aD07a76 0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4)"
v 0xe91D5807CB4a691bA91e56e05332c26649E1BC7b src/NestRebalancer.sol:NestRebalancer --constructor-args "$(cast abi-encode 'c(address)' $ROUTER)"
v 0x9d1176C6540368dae24a37d651F5fA19D5660Ce7 src/NestAgents.sol:NestAgents \
  --constructor-args "$(cast abi-encode 'c(address,address,address)' $ROUTER 0xe91D5807CB4a691bA91e56e05332c26649E1BC7b 0x4FF1c41A25282a8928efaCC0C151ED597B5f84F4)"
v 0xC629c00487BaC0B7D33C65846d1f1Bf9111835b3 src/NestSeller.sol:NestSeller --constructor-args "$(cast abi-encode 'c(address)' $ROUTER)"
exit $failed
