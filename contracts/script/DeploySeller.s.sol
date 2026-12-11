// SPDX-License-Identifier: MIT
pragma solidity 0.8.37;

import {Script, console} from "forge-std/Script.sol";
import {StockRouter} from "../src/StockRouter.sol";
import {NestSeller} from "../src/NestSeller.sol";

/// Deploys NestSeller for Nest's live router. It has no owner and needs no switch-over: set SELLER=<address> in the
/// server's .env and restart web and operator. Rehearse first: node contracts/script/simulate-seller.mjs
contract DeploySeller is Script {
    StockRouter constant ROUTER = StockRouter(0xac124f448e135DC460ffa08aA8b3C68E7b093c55);

    function run() external returns (NestSeller seller) {
        require(block.chainid == 8453, "this is not Base");
        vm.startBroadcast();
        seller = new NestSeller(ROUTER);
        vm.stopBroadcast();
        require(seller.router() == ROUTER && seller.usdc() == ROUTER.usdc() && address(seller.spm()) == address(ROUTER.spm()), "not set as expected");
        console.log("seller", address(seller));
        console.log("block", block.number);
    }
}
