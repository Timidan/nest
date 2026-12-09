// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20, IB20, ICLPool, IFeed, SpendPermission, ISpendPermissionManager, StockRouter} from "./StockRouter.sol";

/// Rebalances a user's stocks inside their own Base Account. In one transaction it sells some of a stock that is over
/// the user's mix and buys stocks of that same mix with the proceeds, all delivered back to the same account. Nest's
/// operator calls it on a weekly pass.
///
/// What the user signs: a spend permission per stock, naming this contract, that lets it take up to a fixed number of
/// that stock's tokens per week (the period must be exactly 7 days). Its extraData is the user's mix: the pools of
/// their stocks and each one's relative weight, (address[] pools, uint16[] weights). A rebalance may sell only a stock
/// of the mix and buy only other stocks of the mix; at least 99% of a sale's proceeds must be bought back in the same
/// transaction (the rest goes to the account). Valued at Chainlink prices, all fresh: the sold stock must start over its
/// target share and every bought stock under its own, none may end on the other side of its target, and the account
/// must end closer to its signed mix than it started. So a rebalance can never move the user to cash or away from their
/// mix, and within one signed mix the stock it can sell adds up to at most about 1.07 times the account's excess over
/// target (prices unchanged). Grants with different mixes could undo each other: Nest keeps one mix's grants live per
/// account, cancelling the old ones on chain before it accepts new ones.
///
/// It has no owner and no settings of its own. Pools, Chainlink feeds, the operator and the pause come from Nest's
/// StockRouter. Every leg is held to a 3% band around a Chainlink price updated within the last 6 hours; with an older
/// price (markets closed) nothing is sold or bought. The operator chooses when, which over-target stock and how much
/// (within the weekly allowance), and how the proceeds are split among the mix. It can never choose the recipient,
/// a stock outside the mix, a worse price, or cash.
contract NestRebalancer {
    uint160 internal constant MIN_SQRT_RATIO = 4295128739;
    uint160 internal constant MAX_SQRT_RATIO = 1461446703485210103287273052203988822378723970342;
    uint256 internal constant BAND_BPS = 300;
    uint256 internal constant FRESH_AGE = 6 hours;
    uint256 internal constant MIN_REINVEST_BPS = 9_900;
    uint48 internal constant WEEK = 7 days;

    StockRouter public immutable router;
    ISpendPermissionManager public immutable spm;
    address public immutable usdc;
    /// A rebalance's memo is used once, so one the operator sends twice is refused the second time.
    mapping(bytes32 memo => bool) public done;

    bool private busy;
    address private activePool;
    address private activeToken;
    bool private activeTokenIs0;
    uint256 private activeLimit;

    struct Buy {
        address pool;
        uint256 usdcIn;
    }

    event Rebalanced(address indexed account, address indexed sold, uint256 units, uint256 proceeds, uint256 reinvested, bytes32 memo);
    event Bought(address indexed account, address indexed stock, uint256 usdcIn, uint256 stockOut, bytes32 memo);

    error IsPaused();
    error NotOperator();
    error Reentered();
    error BadPermission();
    error NoBuys();
    error BadAmount();
    error AlreadyDone(bytes32 memo);
    error PoolNotAllowed(address pool);
    error WrongPool(address pool);
    error NotInMix(address stock);
    error ShortTransfer();
    error PartialFill(uint256 paid, uint256 asked);
    error Slippage(uint256 out, uint256 minOut);
    error OverSpend(uint256 spent, uint256 proceeds);
    error NotReinvested(uint256 spent, uint256 proceeds);
    error BadMix();
    error NotCloser(uint256 before, uint256 afterward);
    error WrongSide(address pool);
    error Overshot(address pool);
    error NoFeed(address pool);
    error StaleFeed(address feed);
    error UnexpectedCallback();
    error OverLimit(uint256 owed, uint256 limit);
    error TransferFailed();

    constructor(StockRouter router_) {
        router = router_;
        spm = router_.spm();
        usdc = router_.usdc();
    }

    /// Sells exactly `units` (8 decimals) of the permission's stock on `sellPool`, then buys each of `buys` with the
    /// proceeds, sending every stock bought (and any USDC under 1% left over) to the permission's account.
    function rebalance(SpendPermission calldata permission, address sellPool, uint256 units, Buy[] calldata buys, bytes32 memo)
        external
        returns (uint256 proceeds)
    {
        if (router.paused()) revert IsPaused();
        if (msg.sender != router.operator()) revert NotOperator();
        if (busy) revert Reentered();
        busy = true;
        address sold = permission.token;
        if (permission.spender != address(this) || sold == usdc || permission.period != WEEK) revert BadPermission();
        (address[] memory mix, uint16[] memory weights) = abi.decode(permission.extraData, (address[], uint16[]));
        _checkMix(mix, weights);
        if (buys.length == 0) revert NoBuys();
        if (units == 0 || units > type(uint160).max) revert BadAmount(); // also bounds it below int256's range
        if (_stockOf(sellPool) != sold || !_inMix(sellPool, mix)) revert NotInMix(sold);
        if (done[memo]) revert AlreadyDone(memo);
        done[memo] = true; // before any outside call

        uint256 before = _sides(permission.account, mix, weights, sellPool, buys, true);
        proceeds = _sell(permission, sellPool, units);
        uint256 spent = _buyAll(permission.account, sellPool, mix, buys, proceeds, memo);
        // A rebalance never just moves stock to cash: at least 99% of the proceeds go back into the mix.
        if (spent * 10_000 < proceeds * MIN_REINVEST_BPS) revert NotReinvested(spent, proceeds);
        if (proceeds > spent && !IERC20(usdc).transfer(permission.account, proceeds - spent)) revert TransferFailed();
        // Nothing traded crossed its target, and the account is closer to its signed mix.
        uint256 afterward = _sides(permission.account, mix, weights, sellPool, buys, false);
        if (afterward >= before) revert NotCloser(before, afterward);
        emit Rebalanced(permission.account, sold, units, proceeds, spent, memo);
        busy = false;
    }

    /// Takes `units` of the permission's stock from the account and sells them, at no less than the floor.
    function _sell(SpendPermission calldata permission, address pool, uint256 units) internal returns (uint256 proceeds) {
        address sold = permission.token;
        uint256 held = IERC20(sold).balanceOf(address(this));
        spm.spend(permission, uint160(units)); // reverts above the user's allowance for the week
        if (IERC20(sold).balanceOf(address(this)) - held != units) revert ShortTransfer();
        proceeds = _swap(pool, sold, units);
        uint256 floor = floorOf(pool, units, true);
        if (proceeds < floor) revert Slippage(proceeds, floor);
    }

    /// Buys each leg with the proceeds, only stocks of the mix and never the one sold, each at no less than its floor,
    /// and sends what it bought to the account.
    function _buyAll(address account, address sellPool, address[] memory mix, Buy[] calldata buys, uint256 proceeds, bytes32 memo)
        internal
        returns (uint256 spent)
    {
        for (uint256 i; i < buys.length; ++i) {
            address stock = _stockOf(buys[i].pool);
            if (stock == _stockOf(sellPool) || !_inMix(buys[i].pool, mix)) revert NotInMix(stock);
            spent += buys[i].usdcIn;
            if (spent > proceeds) revert OverSpend(spent, proceeds); // also bounds every buy below int256's range
            uint256 out = _swap(buys[i].pool, usdc, buys[i].usdcIn);
            uint256 floor = floorOf(buys[i].pool, buys[i].usdcIn, false);
            if (out < floor) revert Slippage(out, floor);
            if (!IB20(stock).transferWithMemo(account, out, memo)) revert TransferFailed();
            emit Bought(account, stock, buys[i].usdcIn, out, memo);
        }
    }

    /// Cancels a user's sell permission on their behalf (their turn-off, relayed by Nest's operator). The user can
    /// always revoke it straight on Coinbase's permission manager too.
    function revoke(SpendPermission calldata permission) external {
        if (msg.sender != router.operator()) revert NotOperator();
        spm.revokeAsSpender(permission);
    }

    /// How far an account is from its mix: the sum over the mix of |its share of the mix's value - the target share|,
    /// in 1e18 units (0 is exactly on target, 2e18 the most possible). Each stock is valued at a fresh Chainlink price.
    function driftOf(address account, address[] memory mix, uint16[] memory weights) public view returns (uint256 d) {
        _checkMix(mix, weights);
        (uint256[] memory share, uint256[] memory target) = _shares(account, mix, weights);
        for (uint256 i; i < mix.length; ++i) d += share[i] > target[i] ? share[i] - target[i] : target[i] - share[i];
    }

    /// Before the trade (`start`), the sold stock must be over its target share and every bought stock under its own;
    /// after it, none may be on the other side. Returns the drift. Execution costs shrink the account's value and so
    /// shift every share a little: these sides keep that from passing for a rebalance.
    function _sides(address account, address[] memory mix, uint16[] memory weights, address sellPool, Buy[] calldata buys, bool start)
        internal
        view
        returns (uint256 d)
    {
        (uint256[] memory share, uint256[] memory target) = _shares(account, mix, weights);
        for (uint256 i; i < mix.length; ++i) {
            d += share[i] > target[i] ? share[i] - target[i] : target[i] - share[i];
            if (mix[i] == sellPool) _side(start, start ? share[i] <= target[i] : share[i] < target[i], sellPool);
        }
        for (uint256 j; j < buys.length; ++j) {
            uint256 i = _indexOf(buys[j].pool, mix);
            _side(start, start ? share[i] >= target[i] : share[i] > target[i], mix[i]);
        }
    }

    function _side(bool start, bool wrong, address pool) internal pure {
        if (wrong && start) revert WrongSide(pool);
        if (wrong) revert Overshot(pool);
    }

    /// Each member's share of the mix's value and its target share, in 1e18 units, at fresh Chainlink prices.
    function _shares(address account, address[] memory mix, uint16[] memory weights)
        internal
        view
        returns (uint256[] memory share, uint256[] memory target)
    {
        share = new uint256[](mix.length);
        target = new uint256[](mix.length);
        uint256 total;
        uint256 wsum;
        for (uint256 i; i < mix.length; ++i) {
            (uint256 answer, uint256 one) = _price(mix[i]);
            // units (8 decimals) times dollars a token (answer / one), scaled to 1e18 per dollar.
            share[i] = IERC20(_stockOf(mix[i])).balanceOf(account) * answer * 1e10 / one;
            total += share[i];
            wsum += weights[i];
        }
        for (uint256 i; i < mix.length; ++i) {
            share[i] = total == 0 ? 0 : share[i] * 1e18 / total;
            target[i] = uint256(weights[i]) * 1e18 / wsum;
        }
    }

    /// A signed mix: as many weights as pools, none zero, and each stock once (one pool per stock).
    function _checkMix(address[] memory mix, uint16[] memory weights) internal view {
        if (mix.length == 0 || mix.length != weights.length) revert BadMix();
        for (uint256 i; i < mix.length; ++i) {
            if (weights[i] == 0) revert BadMix();
            address stock = _stockOf(mix[i]);
            for (uint256 j; j < i; ++j) if (_stockOf(mix[j]) == stock) revert BadMix();
        }
    }

    /// A leg's floor, rounded up: selling `amount` stock units (8 decimals) must bring at least this much USDC
    /// (6 decimals), 3% under the Chainlink price; buying with `amount` USDC must bring at least this many stock units,
    /// at a price at most 3% over it.
    function floorOf(address pool, uint256 amount, bool selling) public view returns (uint256) {
        (uint256 answer, uint256 one) = _price(pool);
        // A token is answer / one dollars; stock has 8 decimals and USDC 6, hence the factor of 100.
        uint256 num = selling ? amount * answer * (10_000 - BAND_BPS) : amount * one * 100 * 10_000;
        uint256 den = selling ? 100 * one * 10_000 : answer * (10_000 + BAND_BPS);
        return (num + den - 1) / den;
    }

    /// A pool's Chainlink price and its scale, updated in the last 6 hours; an older, future-dated or nonpositive
    /// price refuses.
    function _price(address pool) internal view returns (uint256 answer, uint256 one) {
        IFeed feed = router.feedOf(pool);
        if (address(feed) == address(0)) revert NoFeed(pool);
        (, int256 a,, uint256 updatedAt,) = feed.latestRoundData();
        if (a <= 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > FRESH_AGE) revert StaleFeed(address(feed));
        return (uint256(a), 10 ** feed.decimals());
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

    function _inMix(address pool, address[] memory mix) internal pure returns (bool) {
        for (uint256 i; i < mix.length; ++i) if (mix[i] == pool) return true;
        return false;
    }

    function _indexOf(address pool, address[] memory mix) internal pure returns (uint256) {
        for (uint256 i; i < mix.length; ++i) if (mix[i] == pool) return i;
        revert NotInMix(pool);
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
