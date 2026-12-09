// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// Coinbase tokenized stocks on Base (B20) carry a memo on transfer.
interface IB20 is IERC20 {
    function transferWithMemo(address to, uint256 amount, bytes32 memo) external returns (bool);
}

/// Aerodrome Slipstream concentrated-liquidity pool (Uniswap v3 interface).
interface ICLPool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function tickSpacing() external view returns (int24);
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
        external
        returns (int256 amount0, int256 amount1);
}

/// Chainlink price feed for a stock token: USD per token (Coinbase's NAV, which already includes the token's
/// share-to-token ratio, so a token that stands for 8 shares is priced at 8 shares).
interface IFeed {
    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
    function decimals() external view returns (uint8);
}

/// Aerodrome Slipstream pool factory: the only source of pools we accept.
interface ICLFactory {
    function getPool(address tokenA, address tokenB, int24 tickSpacing) external view returns (address);
}

/// Coinbase SpendPermissionManager (Base Account spend permissions).
struct SpendPermission {
    address account;
    address spender;
    address token;
    uint160 allowance;
    uint48 period;
    uint48 start;
    uint48 end;
    uint256 salt;
    bytes extraData;
}

interface ISpendPermissionManager {
    function spend(SpendPermission calldata spendPermission, uint160 value) external;
    function revokeAsSpender(SpendPermission calldata spendPermission) external;
}

/// Takes USDC from the user's own account, within the spend permission the user approved, buys stock tokens on
/// allowlisted USDC pools and sends them straight back to that same account with a memo.
/// The operator chooses when, how much (up to the permission's allowance) and which of the user's picks. It can never
/// choose the recipient, a stock the user did not pick (the picks are signed into the permission's extraData), or a
/// price worse than the Chainlink floor. The split and weights the user also signed are followed by Nest's server;
/// this contract does not read them, so against a stolen operator key the limits are the ones named here.
contract StockRouter {
    uint160 internal constant MIN_SQRT_RATIO = 4295128739;
    uint160 internal constant MAX_SQRT_RATIO = 1461446703485210103287273052203988822378723970342;
    /// B20 token addresses (the standard Coinbase's stock tokens use) start with these 10 bytes (top 80 bits). The
    /// prefix alone does not make a token a Coinbase stock: the owner chooses which pools to allow.
    uint160 internal constant B20_PREFIX = 0xb2000000000000000000;
    /// The price floor the operator cannot loosen: the most a buy may pay above the Chainlink price.
    /// 3% while the feed is fresh; 8% when it has not moved for a while (markets closed); no buy on a dead feed.
    uint256 internal constant FRESH_BAND_BPS = 300;
    uint256 internal constant STALE_BAND_BPS = 800;
    uint256 internal constant FRESH_AGE = 6 hours;
    uint256 internal constant MAX_AGE = 4 days;

    ISpendPermissionManager public immutable spm;
    ICLFactory public immutable factory;
    address public immutable usdc;
    address public owner;
    /// The address the owner has named to take over, until it accepts.
    address public pendingOwner;
    address public operator;
    bool public paused;
    mapping(address pool => bool) public allowedPool;
    mapping(address pool => IFeed) public feedOf;
    /// A memo can be invested once. Nest's server derives the memo from the payment, so whatever it sends, re-sends
    /// or loses track of, it cannot buy one payment twice, and anyone can read whether a memo was bought. The contract
    /// cannot see payments: a stolen operator key could use new memos, and is bounded by the permission's allowance.
    mapping(bytes32 memo => bool) public invested;

    // Set for the length of one swap: the only pool allowed to call back, and the most USDC it may take.
    address private activePool;
    bool private activeUsdcIsToken0;
    uint256 private activeLimit;
    // Set for the length of one invest call, so a second one can never start inside it.
    bool private investing;

    struct Leg {
        address pool;
        uint256 usdcIn;
        uint256 minOut;
    }

    event Invested(address indexed account, address indexed stock, uint256 usdcIn, uint256 stockOut, bytes32 memo);
    event PoolSet(address indexed pool, address feed, bool allowed);
    event OperatorSet(address indexed operator);
    event OwnerProposed(address indexed pendingOwner);
    event OwnerSet(address indexed owner);
    event PausedSet(bool paused);

    error NotOwner();
    error NotPendingOwner();
    error SameKey();
    error NotOperator();
    error IsPaused();
    error BadPermission();
    error PoolNotAllowed(address pool);
    error NotUsdcPool(address pool);
    error NotFactoryPool(address pool);
    error NotStockToken(address token);
    error Slippage(uint256 out, uint256 minOut);
    error UnexpectedCallback();
    error OverLimit(uint256 owed, uint256 limit);
    error NoFeed(address pool);
    error BadFeed(address feed);
    error TooLarge();
    error TransferFailed();
    error NoPicks();
    error NotPicked(address stock);
    error AlreadyInvested(bytes32 memo);
    error PartialFill(uint256 paid, uint256 asked);
    error Reentered();

    constructor(ISpendPermissionManager spm_, address usdc_, ICLFactory factory_, address operator_) {
        spm = spm_;
        usdc = usdc_;
        factory = factory_;
        if (operator_ == msg.sender) revert SameKey(); // a stolen server key must never be able to change pools or lift a pause
        owner = msg.sender;
        operator = operator_;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// Allowing a pool checks it is a real Slipstream pool from the factory, pairing USDC with a Coinbase stock token,
    /// and records the stock's Chainlink feed, which every buy from that pool is then held to.
    function setPool(address pool, IFeed feed, bool allowed) external onlyOwner {
        if (allowed) {
            address t0 = ICLPool(pool).token0();
            address t1 = ICLPool(pool).token1();
            if (t0 != usdc && t1 != usdc) revert NotUsdcPool(pool);
            if (factory.getPool(t0, t1, ICLPool(pool).tickSpacing()) != pool) revert NotFactoryPool(pool);
            address stock = t0 == usdc ? t1 : t0;
            if (uint160(stock) >> 80 != B20_PREFIX) revert NotStockToken(stock);
            // The price floor is written for 8-decimal stock tokens. Wherever the token answers (always, on Base)
            // another figure is refused. A local test chain cannot run Coinbase's tokens, so no answer is let pass.
            (bool answered, bytes memory dec) = stock.staticcall{gas: 50_000}(abi.encodeWithSignature("decimals()"));
            if (answered && dec.length == 32 && abi.decode(dec, (uint256)) != 8) revert NotStockToken(stock);
            if (address(feed) == address(0)) revert NoFeed(pool);
            feed.decimals(); // reverts if this is not a feed
        }
        allowedPool[pool] = allowed;
        feedOf[pool] = feed;
        emit PoolSet(pool, address(feed), allowed);
    }

    /// The fewest stock base units (8 decimals) a buy of `usdcIn` (6 decimals) may return, from the Chainlink price.
    function floorOut(address pool, uint256 usdcIn) public view returns (uint256) {
        IFeed feed = feedOf[pool];
        if (address(feed) == address(0)) revert NoFeed(pool);
        (, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
        uint256 age = block.timestamp - updatedAt;
        if (answer <= 0 || age > MAX_AGE) revert BadFeed(address(feed));
        uint256 band = age <= FRESH_AGE ? FRESH_BAND_BPS : STALE_BAND_BPS;
        // usdcIn / 1e6 dollars at answer / 10^d dollars a token, in 1e8 units: usdcIn * 10^d * 100 / answer.
        // Less the band, in one division rounded up to a whole stock unit: a buy too small to be priced fairly is
        // refused, never given away.
        uint256 num = usdcIn * 10 ** feed.decimals() * 100 * (10_000 - band);
        uint256 den = uint256(answer) * 10_000;
        return (num + den - 1) / den;
    }

    /// Hands the owner's powers to another key (a multisig, say) in two steps, so they can never go to an address
    /// nobody controls: the owner names the next owner, and nothing changes until that address accepts.
    /// Naming the zero address withdraws a proposal.
    function transferOwnership(address next) external onlyOwner {
        pendingOwner = next;
        emit OwnerProposed(next);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        if (msg.sender == operator) revert SameKey();
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnerSet(msg.sender);
    }

    function setOperator(address operator_) external onlyOwner {
        if (operator_ == owner) revert SameKey();
        operator = operator_;
        emit OperatorSet(operator_);
    }

    /// Stops all investing at once, for example if the operator key is in doubt.
    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    /// Ends a permission from the router's side (the router is its spender), so turning Nest off costs the user no
    /// network fee: the user asks, the operator relays. Revoking can only reduce what the router may do, it works while
    /// paused, and the user can always revoke directly on the permission manager without Nest.
    function revoke(SpendPermission calldata permission) external {
        if (msg.sender != operator) revert NotOperator();
        spm.revokeAsSpender(permission);
    }

    function invest(SpendPermission calldata permission, Leg[] calldata legs, bytes32 memo) external {
        if (paused) revert IsPaused();
        if (msg.sender != operator) revert NotOperator();
        if (investing) revert Reentered();
        investing = true;
        if (permission.spender != address(this) || permission.token != usdc) revert BadPermission();
        uint256 total;
        for (uint256 i; i < legs.length; ++i) total += legs[i].usdcIn;
        if (total > type(uint160).max) revert TooLarge(); // also bounds every leg below int256's range
        // The stocks the user picked, signed into the permission: the first field of extraData, an address[].
        // The app signs the rule's split and weights after it; they are not read here.
        address[] memory picks = abi.decode(permission.extraData, (address[]));
        if (picks.length == 0) revert NoPicks();
        if (invested[memo]) revert AlreadyInvested(memo);
        invested[memo] = true; // before any outside call
        uint256 before = IERC20(usdc).balanceOf(address(this));
        spm.spend(permission, uint160(total)); // reverts above the user's allowance for the period

        for (uint256 i; i < legs.length; ++i) _buy(legs[i], permission.account, memo, picks);

        // A swap stopped early by its price limit leaves USDC here. Only what this call brought in goes back,
        // to the account it came from; anything else sitting on the router is not this user's.
        uint256 left = IERC20(usdc).balanceOf(address(this)) - before;
        if (left > 0 && !IERC20(usdc).transfer(permission.account, left)) revert TransferFailed();
        investing = false;
    }

    /// One leg: swap on the allowlisted pool, hold the result to the price floor, deliver it to the account.
    function _buy(Leg calldata leg, address account, bytes32 memo, address[] memory picks) internal {
        if (!allowedPool[leg.pool]) revert PoolNotAllowed(leg.pool);
        bool usdcIsToken0 = ICLPool(leg.pool).token0() == usdc;
        address stock = usdcIsToken0 ? ICLPool(leg.pool).token1() : ICLPool(leg.pool).token0();
        if (!_picked(stock, picks)) revert NotPicked(stock);

        activePool = leg.pool;
        activeUsdcIsToken0 = usdcIsToken0;
        activeLimit = leg.usdcIn;
        (int256 a0, int256 a1) = ICLPool(leg.pool).swap(
            address(this), usdcIsToken0, int256(leg.usdcIn), usdcIsToken0 ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1, ""
        );
        activePool = address(0);
        activeLimit = 0;

        // The pool must take exactly what this leg offered. A swap stopped short for lack of liquidity is refused, so
        // the amount reported, the amount the permission counted and the amount held to the floor are the same.
        uint256 paid = uint256(usdcIsToken0 ? a0 : a1);
        if (paid != leg.usdcIn) revert PartialFill(paid, leg.usdcIn);
        uint256 out = uint256(-(usdcIsToken0 ? a1 : a0));
        uint256 floor = floorOut(leg.pool, leg.usdcIn);
        uint256 minOut = leg.minOut > floor ? leg.minOut : floor;
        if (out < minOut) revert Slippage(out, minOut);
        if (!IB20(stock).transferWithMemo(account, out, memo)) revert TransferFailed();
        emit Invested(account, stock, leg.usdcIn, out, memo);
    }

    function _picked(address stock, address[] memory picks) internal pure returns (bool) {
        for (uint256 i; i < picks.length; ++i) if (picks[i] == stock) return true;
        return false;
    }

    /// Slipstream pools pay the router first, then call back for what is owed. We only ever owe USDC,
    /// and never more than the current leg's amount.
    function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external {
        if (msg.sender != activePool || activePool == address(0)) revert UnexpectedCallback();
        int256 owedDelta = activeUsdcIsToken0 ? amount0Delta : amount1Delta;
        if (owedDelta <= 0) revert UnexpectedCallback();
        uint256 owed = uint256(owedDelta);
        uint256 limit = activeLimit;
        activeLimit = 0; // one payment per swap
        if (owed > limit) revert OverLimit(owed, limit);
        if (!IERC20(usdc).transfer(msg.sender, owed)) revert TransferFailed();
    }
}
