// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {PoseidonT3} from "./poseidon/PoseidonT3.sol";
import {PoseidonT4} from "./poseidon/PoseidonT4.sol";

interface IToken {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
}

interface IWithdrawVerifier {
    function verifyProof(uint256[24] calldata proof, uint256[4] calldata pubSignals) external view returns (bool);
}

/// A client's payment address. It can only hand its tokens to the pool that created it. It has no owner, no
/// initializer and no constructor arguments, so its address depends only on the pool and its boxHash.
contract PayBox {
    address private immutable POOL = msg.sender;

    function release(IToken token, uint256 amount) external {
        require(msg.sender == POOL, "only the pool");
        require(token.transfer(POOL, amount), "transfer failed");
    }
}

/// @title PrivatePool
/// @notice Takes USDC paid to a client's payment box and pays it out to the one wallet that box was made for, with no
/// on-chain link between the two. A box is made for boxHash = Poseidon(wallet, salt); only the wallet's owner (and
/// whoever they share the salt with, such as Nest's payout worker) knows which wallet that is.
/// - A sweep (anyone may call it) moves the box's USDC into the pool as fixed-size notes. The pool computes each note
///   itself, leaf = Poseidon(boxHash, amount, index), so nobody can attach a note to a different wallet.
/// - A withdrawal (anyone may call it) shows a zero-knowledge proof that some note in the tree was made for
///   `recipient`, plus the note's nullifier. It can only pay that recipient, once.
/// Nobody can move funds any other way: there is no owner, no upgrade and no rescue. The pauser can only stop new
/// sweeps; withdrawals can never be stopped. `ceiling` bounds how much the pool holds at once.
contract PrivatePool {
    uint256 internal constant FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint256 public constant LEVELS = 20;
    uint256 public constant MAX_NOTES_PER_SWEEP = 16;
    uint256 public constant COARSE = 5e6; // a box holding $5 or more becomes notes of $5 and up only

    IToken public immutable usdc;
    IWithdrawVerifier public immutable verifier;
    uint256 public immutable ceiling;
    address public immutable pauser;
    bytes32 public immutable boxCodeHash;

    uint256[LEVELS] public zeros; // zeros[i]: root of an empty subtree of height i; an empty leaf is 0
    uint256[LEVELS] internal filled; // the newest left node at each level
    uint256 public root;
    uint256 public nextIndex;
    uint256 public held; // USDC in notes not yet withdrawn
    bool public sweepsPaused;
    mapping(uint256 => bool) public knownRoot; // every root an append produced; older roots hold only funded notes
    mapping(uint256 => bool) public spent;
    mapping(uint256 => uint256) public leftover; // per boxHash: what its last $5-and-up sweep left in the box

    event Swept(uint256 indexed boxHash, uint256 total, uint256 notes);
    event Deposit(uint256 indexed boxHash, uint256 leaf, uint256 index, uint256 amount, uint256 root);
    event Withdrawal(uint256 indexed nullifierHash, address indexed recipient, uint256 amount);
    event SweepsPaused(bool paused);

    constructor(IToken usdc_, IWithdrawVerifier verifier_, uint256 ceiling_, address pauser_) {
        usdc = usdc_;
        verifier = verifier_;
        ceiling = ceiling_;
        pauser = pauser_;
        boxCodeHash = keccak256(type(PayBox).creationCode);
        uint256 z = 0;
        for (uint256 i; i < LEVELS; ++i) {
            zeros[i] = z;
            z = PoseidonT3.hash([z, z]);
        }
        root = z;
        knownRoot[z] = true;
    }

    /// The payment address for a boxHash, whether or not it has been created yet.
    function boxOf(uint256 boxHash) public view returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), bytes32(boxHash), boxCodeHash)))));
    }

    /// The note sizes, largest first, in USDC base units: $100 down to $0.01 in 1-2-5 steps.
    function _sizes() internal pure returns (uint256[13] memory) {
        return [uint256(100e6), 50e6, 20e6, 10e6, 5e6, 2e6, 1e6, 500_000, 200_000, 100_000, 50_000, 20_000, 10_000];
    }

    function isDenomination(uint256 amount) public pure returns (bool) {
        uint256[13] memory sizes = _sizes();
        for (uint256 i; i < sizes.length; ++i) if (amount == sizes[i]) return true;
        return false;
    }

    /// Moves a box's USDC into the pool as notes, largest first, up to MAX_NOTES_PER_SWEEP and the ceiling.
    /// A box holding $5 or more becomes notes of $5 to $100 only, and what is left waits in the box for the next
    /// payment. Under $5, only money paid in since then becomes notes, down to a cent, so a small payment still goes
    /// through but a payment's leftover cents are never split into small notes of their own: those would be rare
    /// amounts that single out the wallet they are paid to. Anything under a cent, past 16 notes, or over the ceiling,
    /// waits in the box for a later sweep.
    function sweep(uint256 boxHash) external returns (uint256 notes) {
        require(!sweepsPaused, "sweeps paused");
        require(boxHash != 0 && boxHash < FIELD, "bad boxHash");
        address box = boxOf(boxHash);
        if (box.code.length == 0) new PayBox{salt: bytes32(boxHash)}();

        uint256[MAX_NOTES_PER_SWEEP] memory amounts;
        uint256 total;
        {
            uint256 balance = usdc.balanceOf(box);
            uint256 smallest = balance >= COARSE ? COARSE : 0;
            uint256 available = smallest > 0 ? balance : balance - leftover[boxHash]; // the box never holds less than its leftover
            uint256 room = ceiling - held;
            if (available > room) available = room;
            uint256 slots = 2 ** LEVELS - nextIndex; // never collect money the tree has no room to record
            while (notes < MAX_NOTES_PER_SWEEP && notes < slots) {
                uint256 d = _largestUpTo(available - total, smallest);
                if (d == 0) break;
                amounts[notes++] = d;
                total += d;
            }
            require(total > 0, "nothing to sweep");
            if (smallest > 0) leftover[boxHash] = balance - total;
        }
        uint256 before = usdc.balanceOf(address(this));
        PayBox(box).release(usdc, total);
        require(usdc.balanceOf(address(this)) == before + total, "short transfer");
        held += total;
        for (uint256 i; i < notes; ++i) {
            uint256 index = nextIndex;
            uint256 leaf = PoseidonT4.hash([boxHash, amounts[i], index]);
            _insert(leaf);
            emit Deposit(boxHash, leaf, index, amounts[i], root);
        }
        emit Swept(boxHash, total, notes);
    }

    /// Pays one note to `recipient`. The proof's public inputs are built here from exactly the values paid out.
    function withdraw(uint256[24] calldata proof, uint256 root_, uint256 nullifierHash, address recipient, uint256 amount) external {
        require(recipient != address(0), "no recipient");
        require(isDenomination(amount), "not a note size");
        require(root_ < FIELD && nullifierHash < FIELD, "not canonical");
        require(knownRoot[root_], "unknown root");
        require(!spent[nullifierHash], "already withdrawn");
        require(verifier.verifyProof(proof, [root_, nullifierHash, uint256(uint160(recipient)), amount]), "bad proof");
        spent[nullifierHash] = true;
        held -= amount;
        require(usdc.transfer(recipient, amount), "transfer failed");
        emit Withdrawal(nullifierHash, recipient, amount);
    }

    function setSweepsPaused(bool paused) external {
        require(msg.sender == pauser, "only the pauser");
        sweepsPaused = paused;
        emit SweepsPaused(paused);
    }

    function _largestUpTo(uint256 amount, uint256 smallest) internal pure returns (uint256) {
        uint256[13] memory sizes = _sizes();
        for (uint256 i; i < sizes.length && sizes[i] >= smallest; ++i) if (amount >= sizes[i]) return sizes[i];
        return 0;
    }

    function _insert(uint256 leaf) internal {
        uint256 index = nextIndex;
        require(index < 2 ** LEVELS, "tree full");
        uint256 node = leaf;
        for (uint256 level; level < LEVELS; ++level) {
            if (index % 2 == 0) {
                filled[level] = node;
                node = PoseidonT3.hash([node, zeros[level]]);
            } else {
                node = PoseidonT3.hash([filled[level], node]);
            }
            index /= 2;
        }
        nextIndex++;
        root = node;
        knownRoot[node] = true;
    }
}
