// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Test, Vm} from "forge-std/Test.sol";
import {PrivatePool, IToken, IWithdrawVerifier} from "../src/PrivatePool.sol";
import {PlonkVerifier} from "../src/PlonkVerifier.sol";

contract TestUSDC {
    mapping(address => uint256) public balanceOf;

    event Transfer(address indexed from, address indexed to, uint256 value); // the operator watches these

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }
}

/// Replays contracts/test/fixtures/pool.json (made by contracts/zk/fixture.mjs with real PLONK proofs): a $437.52
/// payment to one box becomes notes 100, 100, 100, 100, 20, 10, 5 ($2.52 waits), and two of them are withdrawn by proof.
contract PrivatePoolTest is Test {
    TestUSDC usdc;
    PrivatePool pool;
    string json;
    uint256 boxHash;
    address recipient;
    address constant PAUSER = address(0xBEEF);

    function setUp() public {
        json = vm.readFile(string.concat(vm.projectRoot(), "/test/fixtures/pool.json"));
        boxHash = vm.parseUint(vm.parseJsonString(json, ".boxHash"));
        recipient = vm.parseJsonAddress(json, ".recipient");
        usdc = new TestUSDC();
        pool = new PrivatePool(IToken(address(usdc)), IWithdrawVerifier(address(new PlonkVerifier())), 1_000e6, PAUSER);
    }

    function _proof(uint256 i) internal view returns (uint256[24] memory p, uint256 nullifierHash, uint256 amount) {
        string memory at = string.concat(".proofs[", vm.toString(i), "]");
        uint256[] memory words = vm.parseJsonUintArray(json, string.concat(at, ".proof"));
        for (uint256 k; k < 24; ++k) p[k] = words[k];
        nullifierHash = vm.parseUint(vm.parseJsonString(json, string.concat(at, ".nullifierHash")));
        amount = vm.parseUint(vm.parseJsonString(json, string.concat(at, ".amount")));
    }

    function _sweepPayment() internal returns (uint256 notes) {
        usdc.mint(pool.boxOf(boxHash), 437_520_000);
        notes = pool.sweep(boxHash);
    }

    function test_empty_tree_root_matches_the_worker() public view {
        assertEq(pool.root(), vm.parseUint(vm.parseJsonString(json, ".emptyRoot")));
    }

    function test_payment_becomes_notes_and_the_root_matches_the_worker() public {
        assertEq(_sweepPayment(), 7);
        assertEq(usdc.balanceOf(pool.boxOf(boxHash)), 2_520_000, "under $5 waits in the box");
        assertEq(pool.leftover(boxHash), 2_520_000);
        assertEq(pool.held(), 435e6);
        assertEq(pool.root(), vm.parseUint(vm.parseJsonString(json, ".root")), "contract and worker build the same tree");
    }

    function test_a_proof_pays_only_its_recipient_once() public {
        _sweepPayment();
        uint256 root = pool.root();
        (uint256[24] memory p6, uint256 n6, uint256 a6) = _proof(0); // note 6, $5, a non-leftmost path
        (uint256[24] memory p0, uint256 n0, uint256 a0) = _proof(1); // note 0, $100

        vm.expectRevert("bad proof");
        pool.withdraw(p6, root, n6, address(0xBAD), a6); // someone else as recipient
        vm.expectRevert("bad proof");
        pool.withdraw(p6, root, n6, recipient, 10e6); // a different note size
        vm.expectRevert("not a note size");
        pool.withdraw(p6, root, n6, recipient, 7e6);
        vm.expectRevert("unknown root");
        pool.withdraw(p6, root + 1, n6, recipient, a6);

        vm.prank(address(0xCAFE)); // anyone may submit it; it still pays the recipient
        pool.withdraw(p6, root, n6, recipient, a6);
        assertEq(usdc.balanceOf(recipient), 5e6);
        vm.expectRevert("already withdrawn");
        pool.withdraw(p6, root, n6, recipient, a6);

        vm.prank(PAUSER);
        pool.setSweepsPaused(true); // pausing stops new money only; a note can still be withdrawn
        pool.withdraw(p0, root, n0, recipient, a0);
        assertEq(usdc.balanceOf(recipient), 105e6);
        assertEq(pool.held(), 330e6);
    }

    function test_a_small_payment_still_becomes_notes() public {
        usdc.mint(pool.boxOf(boxHash), 750_000); // $0.75 to a new link
        assertEq(pool.sweep(boxHash), 3); // $0.50 + $0.20 + $0.05
        assertEq(pool.held(), 750_000);
        assertEq(usdc.balanceOf(pool.boxOf(boxHash)), 0);
        usdc.mint(pool.boxOf(boxHash), 9_999); // under a cent: waits
        vm.expectRevert("nothing to sweep");
        pool.sweep(boxHash);
    }

    /// The cents a payment leaves are never split into small notes (anyone may call sweep); they join the next payment.
    function test_leftover_cents_wait_for_the_next_payment() public {
        _sweepPayment(); // $2.52 left
        vm.expectRevert("nothing to sweep");
        pool.sweep(boxHash);
        usdc.mint(pool.boxOf(boxHash), 750_000); // a new $0.75: only it becomes notes
        assertEq(pool.sweep(boxHash), 3);
        assertEq(usdc.balanceOf(pool.boxOf(boxHash)), 2_520_000);
        usdc.mint(pool.boxOf(boxHash), 2_480_000); // the box reaches $5: one $5 note, nothing left
        assertEq(pool.sweep(boxHash), 1);
        assertEq(usdc.balanceOf(pool.boxOf(boxHash)), 0);
        assertEq(pool.leftover(boxHash), 0);
    }

    function test_an_older_root_still_works_after_more_deposits() public {
        _sweepPayment();
        uint256 root = pool.root();
        usdc.mint(pool.boxOf(123), 50e6);
        pool.sweep(123);
        assertTrue(pool.root() != root);
        (uint256[24] memory p, uint256 n, uint256 a) = _proof(0);
        pool.withdraw(p, root, n, recipient, a);
        assertEq(usdc.balanceOf(recipient), 5e6);
    }

    function test_nothing_on_chain_names_the_wallet() public {
        vm.recordLogs();
        _sweepPayment();
        bytes32 w = bytes32(uint256(uint160(recipient)));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            for (uint256 t; t < logs[i].topics.length; ++t) assertTrue(logs[i].topics[t] != w, "wallet in a topic");
            for (uint256 o; o + 32 <= logs[i].data.length; o += 32) assertTrue(bytes32(_word(logs[i].data, o)) != w, "wallet in event data");
        }
        bytes memory code = pool.boxOf(boxHash).code;
        for (uint256 o; o + 20 <= code.length; ++o) assertTrue(_addr(code, o) != recipient, "wallet in the box's code");
    }

    function test_ceiling_and_pause_bound_new_money_but_never_withdrawals() public {
        usdc.mint(pool.boxOf(boxHash), 2_000e6);
        pool.sweep(boxHash);
        assertEq(pool.held(), 1_000e6, "the pool stops at its ceiling");
        assertEq(usdc.balanceOf(pool.boxOf(boxHash)), 1_000e6, "the rest waits in the box");

        vm.expectRevert("only the pauser");
        pool.setSweepsPaused(true);
        vm.prank(PAUSER);
        pool.setSweepsPaused(true);
        vm.expectRevert("sweeps paused");
        pool.sweep(boxHash);
    }

    /// The same payment and withdrawal against Base's real USDC, on a fork. Runs only when BASE_RPC_URL is set.
    function test_fork_real_usdc_on_base() public {
        string memory rpc = vm.envOr("BASE_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        IToken real = IToken(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);
        PrivatePool p = new PrivatePool(real, IWithdrawVerifier(address(new PlonkVerifier())), 1_000e6, PAUSER);
        deal(address(real), p.boxOf(boxHash), 437_520_000);
        assertEq(p.sweep(boxHash), 7);
        assertEq(p.root(), vm.parseUint(vm.parseJsonString(json, ".root")));
        (uint256[24] memory pr, uint256 n, uint256 a) = _proof(0);
        uint256 before = real.balanceOf(recipient);
        p.withdraw(pr, p.root(), n, recipient, a);
        assertEq(real.balanceOf(recipient) - before, 5e6);
        assertEq(real.balanceOf(p.boxOf(boxHash)), 2_520_000);
    }

    /// With one slot left in the tree, a sweep takes one note and leaves the rest in the box, instead of reverting.
    function test_a_sweep_never_takes_more_notes_than_the_tree_can_hold() public {
        vm.store(address(pool), bytes32(uint256(41)), bytes32(uint256(2 ** 20 - 1))); // slot 41 is nextIndex (forge inspect PrivatePool storageLayout)
        assertEq(pool.nextIndex(), 2 ** 20 - 1);
        usdc.mint(pool.boxOf(boxHash), 30e6);
        assertEq(pool.sweep(boxHash), 1);
        assertEq(usdc.balanceOf(pool.boxOf(boxHash)), 10e6, "the second note waits in the box");
        vm.expectRevert("nothing to sweep");
        pool.sweep(boxHash);
    }

    function _word(bytes memory b, uint256 o) internal pure returns (uint256 x) {
        assembly { x := mload(add(add(b, 32), o)) }
    }

    function _addr(bytes memory b, uint256 o) internal pure returns (address a) {
        assembly { a := shr(96, mload(add(add(b, 32), o))) }
    }
}
