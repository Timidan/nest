// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {StockRouter, ISpendPermissionManager, ICLFactory, IFeed, ICLPool} from "../src/StockRouter.sol";

/// Deploys the router and allowlists every pool in script/pools.json (stocks with a Chainlink feed, from
/// contracts/script/pools.mjs). The broadcasting key becomes the owner. It must not be the operator, so that a
/// stolen server key can never change pools or lift a pause.
///
/// The builder runs it with their own key; nothing here holds a key:
///   OPERATOR=0x<server key address> forge script script/Deploy.s.sol --rpc-url $BASE_RPC_URL --account <owner> --broadcast
/// Dry run against a fork (no key, nothing sent):
///   OPERATOR=0x...01 forge script script/Deploy.s.sol --fork-url $BASE_RPC_URL --sender 0x<owner address>
contract Deploy is Script {
    address constant SPM = 0xf85210B21cC50302F477BA56686d2019dC9b67Ad;
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant CL_FACTORY = 0x9CB220581b91b0C83223012FE69688b92aD07a76;

    // Field order is alphabetical, as vm.parseJson decodes objects by sorted key.
    struct Entry {
        address feed;
        address pool;
        string ticker;
        address token;
    }

    function run() external returns (StockRouter router) {
        address operator = vm.envAddress("OPERATOR");
        require(block.chainid == 8453, "this is not Base");
        require(operator != address(0), "OPERATOR is the zero address");
        Entry[] memory entries = abi.decode(vm.parseJson(vm.readFile(string.concat(vm.projectRoot(), "/script/pools.json"))), (Entry[]));
        require(entries.length == 11, "pools.json must list the 11 stocks with a feed");
        for (uint256 i; i < entries.length; ++i) {
            for (uint256 j; j < i; ++j) {
                require(entries[i].pool != entries[j].pool && entries[i].token != entries[j].token, "pools.json repeats a pool or a stock");
            }
        }

        vm.startBroadcast();
        router = new StockRouter(ISpendPermissionManager(SPM), USDC, ICLFactory(CL_FACTORY), operator);
        require(router.owner() != operator, "owner and operator must be different keys");
        for (uint256 i; i < entries.length; ++i) {
            Entry memory e = entries[i];
            // The prefix check in setPool proves a B20 token; this proves it is the exact stock on Coinbase's list.
            ICLPool pool = ICLPool(e.pool);
            address stock = pool.token0() == USDC ? pool.token1() : pool.token0();
            require(stock == e.token, string.concat("pool token is not the listed ", e.ticker));
            router.setPool(e.pool, IFeed(e.feed), true);
            require(router.allowedPool(e.pool) && address(router.feedOf(e.pool)) == e.feed, string.concat("not set as listed: ", e.ticker));
        }
        vm.stopBroadcast();

        console.log("router", address(router));
        console.log("owner", router.owner());
        console.log("operator", router.operator());
        console.log("pools allowed", entries.length);
    }
}
