pragma circom 2.2.3;

// Only for the hash-agreement test: the circuit's Poseidon must match circomlibjs (the payout worker) and
// poseidon-solidity (the pool), or every note would be unwithdrawable.
include "circomlib/circuits/poseidon.circom";

template HashCheck() {
    signal input a;
    signal input b;
    signal input c;
    signal output h2;
    signal output h3;
    h2 <== Poseidon(2)([a, b]);
    h3 <== Poseidon(3)([a, b, c]);
}

component main = HashCheck();
