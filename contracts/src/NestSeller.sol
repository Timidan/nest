// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20, ICLPool, IFeed, SpendPermission, ISpendPermissionManager, StockRouter} from "./StockRouter.sol";

/// The part of Coinbase's permission manager only NestSeller uses.
interface IApproveWithSignature {
    function approveWithSignature(SpendPermission calldata spendPermission, bytes calldata signature) external returns (bool);
}

/// Sells a user's stock back to USDC when they ask, without their wallet sending a transaction or paying gas.
///
/// What the user signs is the order itself: a spend permission naming this contract, on one stock, whose allowance is
/// exactly the units to sell, whose life fits inside one period (so it can be spent once), and whose extraData is the
/// least USDC they accept (uint256, 6 decimals). sell() approves the order with the wallet's signature and carries it
/// out in the same transaction, so a signed order is never approved on chain ahead of its sale for anyone to trade
/// around. Anyone holding the signature may send it (Nest's server does, and pays the gas): this contract takes exactly those units, sells them on the stock's pool allowed by Nest's StockRouter, and sends
/// all the USDC to the permission's account, never anywhere else. It refuses a sale under the signed minimum or under
/// the Chainlink floor: 3% under a price updated in the last 6 hours, 8% under an older one (markets closed), and no
/// sale on a price older than 4 days, the router's own bands. An order nobody carries out lapses at its end.
///
/// It has no owner and no settings of its own. Pools, Chainlink feeds and the pause come from the StockRouter.
contract NestSeller {
    uint160 internal constant MIN_SQRT_RATIO = 4295128739;
    uint160 internal constant MAX_SQRT_RATIO = 1461446703485210103287273052203988822378723970342;
    uint256 internal constant FRESH_BAND_BPS = 300;
    uint256 internal constant STALE_BAND_BPS = 800;
    uint256 internal constant FRESH_AGE = 6 hours;
    uint256 internal constant MAX_AGE = 4 days;

    StockRouter public immutable router;
    ISpendPermissionManager public immutable spm;
    address public immutable usdc;

    bool private busy;
    address private activePool;
    address private activeToken;
    bool private activeTokenIs0;
    uint256 private activeLimit;

    event Sold(address indexed account, address indexed stock, uint256 units, uint256 proceeds);

    error IsPaused();
    error Reentered();
    error BadPermission();
    error BadAmount();
    error PoolNotAllowed(address pool);
    error WrongPool(address pool);
    error ShortTransfer();
    error PartialFill(uint256 paid, uint256 asked);
    error Slippage(uint256 out, uint256 minOut);
    error NoFeed(address pool);
    error BadFeed(address feed);
    error UnexpectedCallback();
    error OverLimit(uint256 owed, uint256 limit);
    error TransferFailed();

    constructor(StockRouter router_) {
        router = router_;
        spm = router_.spm();
        usdc = router_.usdc();
    }

    /// Carries out a signed sell order: approves it with `signature`, sells all `permission.allowance` units of its stock
    /// on `pool` and sends the USDC to `permission.account`. An empty signature works only for an order the wallet
    /// approved itself.
    function sell(SpendPermission calldata permission, bytes calldata signature, address pool) external returns (uint256 proceeds) {
        if (router.paused()) revert IsPaused();
        if (busy) revert Reentered();
        busy = true;
        address stock = permission.token;
        // One period spans the whole life, so the allowance can be spent once: the order cannot run twice.
        if (permission.spender != address(this) || stock == usdc || permission.extraData.length != 32 || permission.end <= permission.start
            || uint256(permission.end) - permission.start > permission.period) revert BadPermission();
        if (_stockOf(pool) != stock) revert WrongPool(pool);
        uint256 units = permission.allowance; // a uint160, so it fits int256 below
        if (units == 0) revert BadAmount();
        uint256 asked = abi.decode(permission.extraData, (uint256));

        // Returns false for an order the wallet revoked; reverts on a bad signature.
        if (signature.length != 0 && !IApproveWithSignature(address(spm)).approveWithSignature(permission, signature)) revert BadPermission();
        uint256 held = IERC20(stock).balanceOf(address(this));
        spm.spend(permission, uint160(units)); // reverts once spent, before its start or after its end
        if (IERC20(stock).balanceOf(address(this)) - held != units) revert ShortTransfer();
        proceeds = _swap(pool, stock, units);
        uint256 floor = floorOf(pool, units);
        if (asked > floor) floor = asked;
        if (proceeds < floor) revert Slippage(proceeds, floor);
        if (!IERC20(usdc).transfer(permission.account, proceeds)) revert TransferFailed();
        emit Sold(permission.account, stock, units, proceeds);
        busy = false;
    }

    /// The least USDC (6 decimals) selling `units` (8 decimals) on `pool` may bring: the Chainlink value less the band,
    /// rounded up.
    function floorOf(address pool, uint256 units) public view returns (uint256) {
        IFeed feed = router.feedOf(pool);
        if (address(feed) == address(0)) revert NoFeed(pool);
        (, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
        if (answer <= 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > MAX_AGE) revert BadFeed(address(feed));
        uint256 band = block.timestamp - updatedAt <= FRESH_AGE ? FRESH_BAND_BPS : STALE_BAND_BPS;
        // A token is answer / 10^d dollars; stock has 8 decimals and USDC 6, hence the factor of 100.
        uint256 den = 100 * 10 ** feed.decimals() * 10_000;
        return (units * uint256(answer) * (10_000 - band) + den - 1) / den;
    }

    /// The stock an allowed pool trades against USDC.
    function _stockOf(address pool) internal view returns (address) {
        if (!router.allowedPool(pool)) revert PoolNotAllowed(pool);
        address t0 = ICLPool(pool).token0();
        address t1 = ICLPool(pool).token1();
        if (t0 == usdc) return t1;
        if (t1 == usdc) return t0;
        revert WrongPool(pool);
    }

    /// Swaps exactly `amountIn` of `tokenIn` on `pool` and returns what came out. A swap stopped short is refused.
    function _swap(address pool, address tokenIn, uint256 amountIn) internal returns (uint256) {
        bool inIs0 = ICLPool(pool).token0() == tokenIn;
        activePool = pool;
        activeToken = tokenIn;
        activeTokenIs0 = inIs0;
        activeLimit = amountIn;
        (int256 a0, int256 a1) = ICLPool(pool).swap(address(this), inIs0, int256(amountIn), inIs0 ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1, "");
        activePool = address(0);
        activeToken = address(0);
        activeLimit = 0;
        uint256 paid = uint256(inIs0 ? a0 : a1);
        if (paid != amountIn) revert PartialFill(paid, amountIn);
        return uint256(-(inIs0 ? a1 : a0));
    }

    /// The pool asks for what it was given. Only the pool of the swap in progress, only once, only up to its amount.
    function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external {
        if (msg.sender != activePool || activePool == address(0)) revert UnexpectedCallback();
        int256 owedDelta = activeTokenIs0 ? amount0Delta : amount1Delta;
        if (owedDelta <= 0) revert UnexpectedCallback();
        uint256 owed = uint256(owedDelta);
        uint256 limit = activeLimit;
        activeLimit = 0; // one payment per swap
        if (owed > limit) revert OverLimit(owed, limit);
        if (!IERC20(activeToken).transfer(msg.sender, owed)) revert TransferFailed();
    }
}
