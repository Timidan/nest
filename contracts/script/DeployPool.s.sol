// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Script, console} from "forge-std/Script.sol";
import {PrivatePool, IToken, IWithdrawVerifier} from "../src/PrivatePool.sol";
import {PlonkVerifier} from "../src/PlonkVerifier.sol";

/// Deploys the private pay-in pool: the PLONK verifier for contracts/zk/circuits/withdraw.circom (built by
/// contracts/zk/build.sh), and PrivatePool with its Poseidon libraries (forge deploys and links them). CEILING is the most
/// USDC the pool may hold at once, in whole dollars. The deployer becomes the pauser, who can only stop new sweeps.
contract DeployPool is Script {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    function run() external returns (PrivatePool pool) {
        require(block.chainid == 8453, "this is not Base");
        uint256 ceiling = vm.envUint("CEILING") * 1e6;
        require(ceiling >= 5e6 && ceiling <= 10_000e6, "CEILING is in whole dollars, $5 to $10,000");
        vm.startBroadcast();
        PlonkVerifier verifier = new PlonkVerifier();
        pool = new PrivatePool(IToken(USDC), IWithdrawVerifier(address(verifier)), ceiling, msg.sender);
        vm.stopBroadcast();
        console.log("pool", address(pool));
        console.log("verifier", address(verifier));
        console.log("box code hash");
        console.logBytes32(pool.boxCodeHash());
        console.log("block", block.number);
    }
}
