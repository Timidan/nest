// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Script, console} from "forge-std/Script.sol";
import {StockRouter} from "../src/StockRouter.sol";
import {NestRebalancer} from "../src/NestRebalancer.sol";

/// Deploys NestRebalancer for Nest's live StockRouter. It has no owner and no settings: pools, feeds, operator and pause
/// are read from the router. Rehearse first: node contracts/script/simulate-rebalancer.mjs
contract DeployRebalancer is Script {
    StockRouter constant ROUTER = StockRouter(0xac124f448e135DC460ffa08aA8b3C68E7b093c55);

    function run() external returns (NestRebalancer reb) {
        require(block.chainid == 8453, "this is not Base");
        require(address(ROUTER).code.length > 0 && ROUTER.usdc() == 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913, "not Nest's router");
        vm.startBroadcast();
        reb = new NestRebalancer(ROUTER);
        vm.stopBroadcast();
        require(reb.router() == ROUTER && reb.usdc() == ROUTER.usdc() && reb.spm() == ROUTER.spm(), "rebalancer does not read the router");
        console.log("rebalancer", address(reb));
        console.log("block", block.number);
    }
}
