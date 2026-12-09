// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Test} from "forge-std/Test.sol";
import {PoseidonT3} from "../src/poseidon/PoseidonT3.sol";
import {PoseidonT4} from "../src/poseidon/PoseidonT4.sol";

/// The pool's Poseidon must equal the circuit's and the payout worker's. Vectors come from contracts/zk/hashcheck.mjs,
/// which checks the circuit against circomlibjs first.
contract PoseidonAgreementTest is Test {
    function test_pool_hashes_match_the_circuit() public view {
        string memory json = vm.readFile(string.concat(vm.projectRoot(), "/test/fixtures/poseidon.json"));
        for (uint256 i; i < 3; ++i) {
            string memory at = string.concat(".[", vm.toString(i), "]");
            uint256 a = vm.parseUint(vm.parseJsonString(json, string.concat(at, ".a")));
            uint256 b = vm.parseUint(vm.parseJsonString(json, string.concat(at, ".b")));
            uint256 c = vm.parseUint(vm.parseJsonString(json, string.concat(at, ".c")));
            assertEq(PoseidonT3.hash([a, b]), vm.parseUint(vm.parseJsonString(json, string.concat(at, ".h2"))), "2 inputs");
            assertEq(PoseidonT4.hash([a, b, c]), vm.parseUint(vm.parseJsonString(json, string.concat(at, ".h3"))), "3 inputs");
        }
    }
}
