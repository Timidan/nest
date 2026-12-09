#!/usr/bin/env bash
# Builds the withdrawal circuit and its on-chain verifier, reproducibly from pinned inputs:
# circom 2.2.3 (.tools/bin/circom), circomlib 2.0.5, snarkjs 0.7.6 and the PSE perpetual powers of tau ppot_0080_15
# (pse-trusted-setup-ppot S3, 37,842,066 bytes). PLONK: no circuit-specific trusted step, so nobody (Nest included)
# holds a secret that could forge a proof.
set -euo pipefail
cd "$(dirname "$0")/../.."
B=contracts/zk/build/withdraw
mkdir -p "$B"
# The setup file must be exactly the one this circuit's verifier was built and reviewed with. Its link to PSE's ceremony
# is checked by `npx snarkjs powersoftau verify` (slow: the beacon alone is 2^31 hashes).
echo "4a8eb5a754ed4710d6ad603c2e1a89c72325a448e4474f8694d2c71c7c272f3d  contracts/zk/ptau/ppot_0080_15.ptau" | sha256sum -c -
.tools/bin/circom contracts/zk/circuits/withdraw.circom --r1cs --wasm -l node_modules -o "$B"
npx snarkjs r1cs info "$B/withdraw.r1cs"
npx snarkjs plonk setup "$B/withdraw.r1cs" contracts/zk/ptau/ppot_0080_15.ptau "$B/withdraw.zkey"
npx snarkjs zkey export verificationkey "$B/withdraw.zkey" "$B/verification_key.json"
npx snarkjs zkey export solidityverifier "$B/withdraw.zkey" contracts/src/PlonkVerifier.sol
sha256sum "$B/withdraw_js/withdraw.wasm" "$B/withdraw.zkey" contracts/src/PlonkVerifier.sol
