// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SpendPermission} from "../src/StockRouter.sol";

// Stand-ins for the chain as the operator sees it, used only by contracts/script/recover.mjs on a local anvil chain.
// Coinbase's stock tokens cannot run on a local chain, so the real router cannot complete a buy there. These keep the
// same state the operator settles on (approved, revoked, invested) and nothing else: no money moves.

/// What the operator reads from Coinbase's SpendPermissionManager: is a permission approved, is it revoked.
contract FakeManager {
    struct PeriodSpend {
        uint48 start;
        uint48 end;
        uint160 spend;
    }

    mapping(bytes32 => bool) public approved;
    mapping(bytes32 => bool) public revoked;

    function getHash(SpendPermission calldata p) public pure returns (bytes32) {
        return keccak256(abi.encode(p));
    }

    function isApproved(SpendPermission calldata p) public view returns (bool) {
        return approved[getHash(p)] && !revoked[getHash(p)];
    }

    function isRevoked(SpendPermission calldata p) external view returns (bool) {
        return revoked[getHash(p)];
    }

    function approveWithSignature(SpendPermission calldata p, bytes calldata) external returns (bool) {
        if (revoked[getHash(p)]) return false;
        approved[getHash(p)] = true;
        return true;
    }

    function revokeAsSpender(SpendPermission calldata p) external {
        revoked[getHash(p)] = true;
    }

    function getCurrentPeriod(SpendPermission calldata) external pure returns (PeriodSpend memory) {
        return PeriodSpend(0, 0, 0);
    }
}

/// The router's outward behaviour for the operator: a payment is invested at most once, only under a permission that
/// is approved and not revoked, and a revoke goes through to the manager.
contract FakeRouter {
    struct Leg {
        address pool;
        uint256 usdcIn;
        uint256 minOut;
    }

    FakeManager public immutable spm;
    mapping(bytes32 memo => bool) public invested;

    event Invested(address indexed account, address indexed stock, uint256 usdcIn, uint256 stockOut, bytes32 memo);

    error AlreadyInvested(bytes32 memo);
    error BadPermission();

    constructor(FakeManager spm_) {
        spm = spm_;
    }

    function invest(SpendPermission calldata p, Leg[] calldata legs, bytes32 memo) external {
        if (invested[memo]) revert AlreadyInvested(memo);
        if (!spm.isApproved(p)) revert BadPermission();
        invested[memo] = true;
        for (uint256 i; i < legs.length; ++i) emit Invested(p.account, legs[i].pool, legs[i].usdcIn, legs[i].usdcIn, memo);
    }

    function revoke(SpendPermission calldata p) external {
        spm.revokeAsSpender(p);
    }
}

/// Multicall3's aggregate3, placed at its usual address on a local chain so the operator's holdings read runs unchanged.
contract FakeMulticall3 {
    struct Call3 {
        address target;
        bool allowFailure;
        bytes callData;
    }

    struct Result {
        bool success;
        bytes returnData;
    }

    function aggregate3(Call3[] calldata calls) external payable returns (Result[] memory r) {
        r = new Result[](calls.length);
        for (uint256 i; i < calls.length; ++i) {
            (r[i].success, r[i].returnData) = calls[i].target.call(calls[i].callData);
            require(calls[i].allowFailure || r[i].success, "call failed");
        }
    }
}

/// A stock token's balance and a pool's price, as the operator reads them. Every balance is zero.
contract FakeStockAndPool {
    function balanceOf(address) external pure returns (uint256) {
        return 0;
    }

    function slot0() external pure returns (uint160, int24, uint16, uint16, uint16, bool) {
        return (79228162514264337593543950336, 0, 0, 0, 0, true);
    }
}

/// A stock token the account holds one of (1e8 units), for the rebalancing run.
contract FakeHeldStock {
    function balanceOf(address) external pure returns (uint256) {
        return 1e8;
    }
}

/// A Chainlink feed at $150 that is always fresh.
contract FakeFreshFeed {
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, 150e8, block.timestamp, block.timestamp, 1);
    }

    function decimals() external pure returns (uint8) {
        return 8;
    }
}

/// NestRebalancer's outward behaviour for the operator: a rebalance goes through at most once per memo, only under an
/// approved sell limit; a sale brings $150 a token; spending over the proceeds or under 99% of them is refused with
/// the real contract's errors (the operator learns the proceeds from them); a revoke goes through to the manager.
contract FakeRebalancer {
    struct Buy {
        address pool;
        uint256 usdcIn;
    }

    FakeManager public immutable spm;
    mapping(bytes32 memo => bool) public done;

    event Rebalanced(address indexed account, address indexed sold, uint256 units, uint256 proceeds, uint256 reinvested, bytes32 memo);
    event Bought(address indexed account, address indexed stock, uint256 usdcIn, uint256 stockOut, bytes32 memo);

    error AlreadyDone(bytes32 memo);
    error UnauthorizedSpendPermission();
    error OverSpend(uint256 spent, uint256 proceeds);
    error NotReinvested(uint256 spent, uint256 proceeds);

    constructor(FakeManager spm_) {
        spm = spm_;
    }

    function rebalance(SpendPermission calldata p, address, uint256 units, Buy[] calldata buys, bytes32 memo) external returns (uint256 proceeds) {
        if (done[memo]) revert AlreadyDone(memo);
        if (!spm.isApproved(p)) revert UnauthorizedSpendPermission();
        proceeds = units * 150 / 100;
        uint256 spent;
        for (uint256 i; i < buys.length; ++i) spent += buys[i].usdcIn;
        if (spent > proceeds) revert OverSpend(spent, proceeds);
        if (spent * 10_000 < proceeds * 9_900) revert NotReinvested(spent, proceeds);
        done[memo] = true;
        emit Rebalanced(p.account, p.token, units, proceeds, spent, memo);
        for (uint256 i; i < buys.length; ++i) emit Bought(p.account, buys[i].pool, buys[i].usdcIn, buys[i].usdcIn, memo);
    }

    function revoke(SpendPermission calldata p) external {
        spm.revokeAsSpender(p);
    }
}
