pragma circom 2.2.3;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";

// Proves that one note in the pool belongs to `recipient`, for `amount`, and gives its one-time nullifier, without
// saying which note it is. A note is the leaf Poseidon(boxHash, amount, index) the pool wrote when it took the USDC,
// where boxHash = Poseidon(recipient, salt) is the only thing the client's payment address knows about the recipient.
// The proof can therefore only ever pay the wallet that the box was made for.
template Withdraw(levels) {
    signal input root;
    signal input nullifierHash;
    signal input recipient;
    signal input amount;

    signal input salt;
    signal input index;
    signal input pathElements[levels];

    // One index, as exactly `levels` Boolean bits: they pick left or right at every level, and the same index is in
    // the leaf and the nullifier, so a note has one nullifier however it is proved.
    signal bits[levels] <== Num2Bits(levels)(index);

    signal boxHash <== Poseidon(2)([recipient, salt]);
    signal node[levels + 1];
    node[0] <== Poseidon(3)([boxHash, amount, index]);

    signal left[levels];
    signal right[levels];
    for (var i = 0; i < levels; i++) {
        // bit 0: this node is the left child; bit 1: the right child.
        left[i] <== node[i] + bits[i] * (pathElements[i] - node[i]);
        right[i] <== pathElements[i] + bits[i] * (node[i] - pathElements[i]);
        node[i + 1] <== Poseidon(2)([left[i], right[i]]);
    }
    root === node[levels];
    signal nullifier <== Poseidon(2)([salt, index]);
    nullifierHash === nullifier;
}

component main {public [root, nullifierHash, recipient, amount]} = Withdraw(20);
