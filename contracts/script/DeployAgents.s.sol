// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Script, console} from "forge-std/Script.sol";
import {StockRouter} from "../src/StockRouter.sol";
import {NestRebalancer} from "../src/NestRebalancer.sol";
import {NestAgents} from "../src/NestAgents.sol";

/// Deploys NestAgents for Nest's live router and rebalancer, with the router's current operator (Nest's server key) as
/// its server. It does not switch anything over: the router's owner then calls router.setOperator(<this address>) once
/// the server runs with NEXT_PUBLIC_AGENTS set (DEPLOY.md). Rehearse first: node contracts/script/simulate-agents.mjs
contract DeployAgents is Script {
    StockRouter constant ROUTER = StockRouter(0xac124f448e135DC460ffa08aA8b3C68E7b093c55);
    NestRebalancer constant REBALANCER = NestRebalancer(0xe91D5807CB4a691bA91e56e05332c26649E1BC7b);

    function run() external returns (NestAgents seats) {
        require(block.chainid == 8453, "this is not Base");
        require(address(REBALANCER.router()) == address(ROUTER), "not Nest's rebalancer");
        address server = ROUTER.operator();
        vm.startBroadcast();
        seats = new NestAgents(ROUTER, REBALANCER, server);
        vm.stopBroadcast();
        require(seats.router() == ROUTER && seats.rebalancer() == REBALANCER && seats.server() == server, "not set as expected");
        console.log("agents", address(seats));
        console.log("server", server);
        console.log("block", block.number);
    }
}
