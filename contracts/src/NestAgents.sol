// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SpendPermission, StockRouter} from "./StockRouter.sol";
import {NestRebalancer} from "./NestRebalancer.sol";

/// Agent seats for Nest wallets. This contract is the StockRouter's operator, so every buy and rebalance on a Nest
/// wallet passes through it. It forwards calls from Nest's server, and from any agent a wallet has approved here for
/// itself (Bankr's, for one). An agent pays its own gas and calls with one of the wallet's own approved permissions, so
/// the router and the rebalancer hold it to what they enforce on chain: stock only back to the wallet, only the
/// permission's picks or mix, its allowance for the period (shared with the server), and the Chainlink floors (3% under,
/// 8% while markets are closed). They do not hold it to the rest of the rule, which only Nest's server follows: the
/// weights, the share kept as cash, investing only when pay arrives, waiting for Base to settle. A permission the wallet
/// replaced or turned off stays usable until its revocation lands on Base. An agent can act only for a wallet that
/// approved it, only with the rights that wallet gave it, and the wallet removes it with one call.
///
/// The router and rebalancer use each memo once across all wallets, so an agent's memo is hashed with the wallet and the
/// agent: it can never use up a memo Nest's server will need for a payment, nor one of another wallet's agents.
contract NestAgents {
    uint8 public constant INVEST = 1;
    uint8 public constant REBALANCE = 2;

    StockRouter public immutable router;
    NestRebalancer public immutable rebalancer;
    /// Nest's server key. Its memos pass through unchanged.
    address public server;
    mapping(address account => mapping(address agent => uint8 rights)) public rightsOf;

    event AgentSet(address indexed account, address indexed agent, uint8 rights);
    event ServerSet(address indexed server);

    error NotOwner();
    error NotAllowed();
    error SameKey();
    error BadAgent();

    constructor(StockRouter router_, NestRebalancer rebalancer_, address server_) {
        if (address(rebalancer_.router()) != address(router_)) revert BadAgent();
        if (server_ == address(0) || server_ == router_.owner() || server_ == router_.pendingOwner()) revert SameKey();
        router = router_;
        rebalancer = rebalancer_;
        server = server_;
        emit ServerSet(server_);
    }

    /// The router's owner rotates the server key here, as it would on the router.
    function setServer(address server_) external {
        if (msg.sender != router.owner()) revert NotOwner();
        if (server_ == address(0) || server_ == msg.sender || server_ == router.pendingOwner()) revert SameKey();
        server = server_;
        emit ServerSet(server_);
    }

    /// Called by a Nest wallet: give `agent` the rights INVEST and/or REBALANCE over this wallet, or 0 to remove it.
    /// Removing always works, even for a key that has since become Nest's server.
    function setAgent(address agent, uint8 rights) external {
        if (agent == address(0) || rights > INVEST | REBALANCE) revert BadAgent();
        if (rights != 0 && (agent == msg.sender || agent == server)) revert BadAgent();
        rightsOf[msg.sender][agent] = rights;
        emit AgentSet(msg.sender, agent, rights);
    }

    function invest(SpendPermission calldata permission, StockRouter.Leg[] calldata legs, bytes32 memo) external {
        router.invest(permission, legs, _memo(permission.account, memo, INVEST));
    }

    function rebalance(
        SpendPermission calldata permission,
        address sellPool,
        uint256 units,
        NestRebalancer.Buy[] calldata buys,
        bytes32 memo
    ) external returns (uint256) {
        return rebalancer.rebalance(permission, sellPool, units, buys, _memo(permission.account, memo, REBALANCE));
    }

    /// Nest's server relays a user's turn-off, as before. Agents cannot; a wallet can always revoke directly.
    function revoke(SpendPermission calldata permission) external {
        if (!_isServer()) revert NotAllowed();
        if (permission.spender == address(rebalancer)) rebalancer.revoke(permission);
        else router.revoke(permission);
    }

    /// The memo an agent's call will be recorded under.
    function agentMemo(address account, address agent, bytes32 memo) public pure returns (bytes32) {
        return keccak256(abi.encode(account, agent, memo));
    }

    /// The server key acts only while it is not also the router's owner: one key must never both trade and change pools
    /// or lift a pause (the router's own check sees this contract as the operator, not the key behind it).
    function _isServer() internal view returns (bool) {
        if (msg.sender != server) return false;
        if (msg.sender == router.owner()) revert SameKey();
        return true;
    }

    function _memo(address account, bytes32 memo, uint8 right) internal view returns (bytes32) {
        if (_isServer()) return memo;
        if (rightsOf[account][msg.sender] & right == 0) revert NotAllowed();
        return agentMemo(account, msg.sender, memo);
    }
}
