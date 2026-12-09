// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StockRouter, SpendPermission, ISpendPermissionManager, IERC20, ICLFactory, IFeed} from "../src/StockRouter.sol";

interface ISmartWalletFactory {
    function createAccount(bytes[] calldata owners, uint256 nonce) external returns (address);
}

interface ISmartWallet {
    function execute(address target, uint256 value, bytes calldata data) external payable;
    function addOwnerAddress(address owner) external;
}

interface ISPM {
    function approve(SpendPermission calldata spendPermission) external returns (bool);
}

/// A feed that reports whatever price it was built with, fresh every block. Used by simulate.mjs to show the
/// router's price floor refusing a buy far from the reference price, whatever minOut the operator passes.
contract FakeFeed {
    int256 internal answer;
    constructor(int256 answer_) { answer = answer_; }
    function decimals() external pure returns (uint8) { return 8; }
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, block.timestamp, block.timestamp, 1);
    }
}

/// Looks like the USDC/NVDAc pool from the outside, but the factory never made it.
contract FakePool {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant NVDAC = 0xb20000000000000000000078ee7ce2fE4908108C;
    function token0() external pure returns (address) { return NVDAC; }
    function token1() external pure returns (address) { return USDC; }
    function tickSpacing() external pure returns (int24) { return 10; }
}

/// Runs against a Base mainnet fork: a real Coinbase smart wallet, the real SpendPermissionManager,
/// the real USDC/NVDAc Aerodrome pool and the real NVDAc B20 token.
contract StockRouterForkTest is Test {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant NVDAC = 0xb20000000000000000000078ee7ce2fE4908108C;
    address constant NVDAC_POOL = 0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC;
    address constant SPM = 0xf85210B21cC50302F477BA56686d2019dC9b67Ad;
    address constant WALLET_FACTORY = 0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a;
    address constant CL_FACTORY = 0x9CB220581b91b0C83223012FE69688b92aD07a76;
    IFeed constant NVDA_FEED = IFeed(0x04689a41629776563E6822F76f2e57D148d28513);

    StockRouter router;
    address user = makeAddr("user");
    address operator = makeAddr("operator"); // never the owner (this contract)
    address wallet;
    SpendPermission permission;

    function setUp() public {
        vm.createSelectFork(vm.envOr("BASE_RPC_URL", string("https://base-rpc.publicnode.com")));
        router = new StockRouter(ISpendPermissionManager(SPM), USDC, ICLFactory(CL_FACTORY), operator);
        router.setPool(NVDAC_POOL, NVDA_FEED, true);

        bytes[] memory owners = new bytes[](1);
        owners[0] = abi.encode(user);
        wallet = ISmartWalletFactory(WALLET_FACTORY).createAccount(owners, 0);
        vm.prank(NVDAC_POOL); // the pool holds USDC; use it as the faucet
        IERC20(USDC).transfer(wallet, 100e6);

        permission = SpendPermission({
            account: wallet, spender: address(router), token: USDC, allowance: 20e6, period: 7 days,
            start: uint48(block.timestamp), end: uint48(block.timestamp + 30 days), salt: 0, extraData: abi.encode(picks())
        });
        // What Base Account does on the user's approval: the manager becomes an owner, then the permission is approved.
        vm.startPrank(user);
        ISmartWallet(wallet).execute(wallet, 0, abi.encodeCall(ISmartWallet.addOwnerAddress, (SPM)));
        ISmartWallet(wallet).execute(SPM, 0, abi.encodeCall(ISPM.approve, (permission)));
        vm.stopPrank();
    }

    function picks() internal pure returns (address[] memory p) {
        p = new address[](1);
        p[0] = NVDAC;
    }

    function legs(uint256 amount) internal pure returns (StockRouter.Leg[] memory l) { // used by the allowance test
        l = new StockRouter.Leg[](1);
        l[0] = StockRouter.Leg({pool: NVDAC_POOL, usdcIn: amount, minOut: 1});
    }

    // The buy-and-deliver path is tested by contracts/script/simulate.mjs with eth_simulateV1 on real Base state:
    // Coinbase's stock tokens are native to Base's node, so a local fork cannot execute them.

    function test_cannot_take_more_than_the_users_allowance() public {
        vm.expectRevert();
        vm.prank(operator);
        router.invest(permission, legs(25e6), bytes32("too-much"));
    }

    function test_refuses_a_pool_the_factory_did_not_make() public {
        address fake = address(new FakePool());
        vm.expectRevert(abi.encodeWithSelector(StockRouter.NotFactoryPool.selector, fake));
        router.setPool(fake, NVDA_FEED, true);
    }

    function test_ownership_moves_only_when_the_named_owner_accepts() public {
        // The owner and the operator can never be one key: not by rotation, not by handover.
        vm.expectRevert(StockRouter.SameKey.selector);
        router.setOperator(address(this));
        router.transferOwnership(operator);
        vm.expectRevert(StockRouter.SameKey.selector);
        vm.prank(operator);
        router.acceptOwnership();

        address next = makeAddr("next owner");
        router.transferOwnership(next);
        assertEq(router.owner(), address(this)); // nothing moves until it is accepted
        vm.expectRevert(StockRouter.NotPendingOwner.selector);
        router.acceptOwnership(); // not the named address
        vm.prank(next);
        router.acceptOwnership();
        assertEq(router.owner(), next);
        vm.expectRevert(StockRouter.NotOwner.selector);
        router.setPaused(true); // the old owner has no powers left
    }

    function test_the_floor_rounds_up_so_dust_is_never_given_away() public {
        router.setPool(NVDAC_POOL, IFeed(address(new FakeFeed(200e8))), true); // $200 a token, fresh
        // 4 millionths of a dollar is worth 2 stock units; 97% of that is 1.94, which must round up to 2, not down to 1.
        assertEq(router.floorOut(NVDAC_POOL, 4), 2);
        assertEq(router.floorOut(NVDAC_POOL, 1), 1); // the smallest buy must still return a whole unit, which it cannot
        assertEq(router.floorOut(NVDAC_POOL, 200e6), 0.97e8); // $200 at $200 a token: 0.97 of a token, exactly
    }

    function test_pause_stops_investing() public {
        router.setPaused(true);
        vm.expectRevert(StockRouter.IsPaused.selector);
        vm.prank(operator);
        router.invest(permission, legs(5e6), bytes32("paused"));
    }
}
