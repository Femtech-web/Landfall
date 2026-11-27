// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {Intent, IntentLib} from "../intent/Intent.sol";
import {Windows} from "../intent/Windows.sol";

/// @title DepartEscrow
/// @notice The QIE leg of an intent that leaves QIE. QUSDC has neither EIP-3009 nor a permit, so the depositor locks
/// it themselves, after approving this contract. Everything after the lock is SourceEscrow's: the filler redeems with
/// the secret the depositor reveals on the destination chain, before `srcExpiry`; from `srcExpiry` on, anyone refunds
/// the depositor. There is no owner and no path that moves locked funds anywhere else. Exposure caps are fixed at
/// deployment.
contract DepartEscrow is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Locked,
        Claimed,
        Refunded
    }

    struct Lock {
        Status status;
        uint256 amount;
        address fillerPayout;
        address refundTo;
        uint256 maxRefundTip;
        bytes32 hashlock;
        uint256 expiry;
    }

    IERC20 public immutable token;
    uint256 public immutable maxAmount;
    uint256 public immutable maxOpen;
    uint256 public immutable minClaimWindow;
    uint256 public immutable minSettlementGap;
    uint256 public immutable maxLockDuration;

    uint256 public openAmount;
    mapping(bytes32 id => Lock) public locks;

    event Locked(
        bytes32 indexed id,
        address indexed depositor,
        address indexed filler,
        uint256 amount,
        bytes32 hashlock,
        uint256 expiry
    );
    event Claimed(bytes32 indexed id, bytes32 secret, address payout, uint256 amount);
    event Refunded(bytes32 indexed id, address refundTo, uint256 amount, address tipTo, uint256 tip);

    error WrongChain();
    error WrongEscrow();
    error WrongToken();
    error UnsupportedVersion();
    error ZeroAddress();
    error AmountOutOfRange();
    error OpenExposureExceeded();
    error LockTooLong();
    error AlreadyExists();
    error NotDepositor();
    error OutsideLockWindow();
    error NotLocked();
    error BadSecret();
    error Expired();
    error NotExpired();
    error UnexpectedBalance();

    constructor(
        IERC20 token_,
        uint256 maxAmount_,
        uint256 maxOpen_,
        uint256 minClaimWindow_,
        uint256 minSettlementGap_,
        uint256 maxLockDuration_
    ) {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
        maxAmount = maxAmount_;
        maxOpen = maxOpen_;
        minClaimWindow = minClaimWindow_;
        minSettlementGap = minSettlementGap_;
        maxLockDuration = maxLockDuration_;
    }

    /// @notice Lock the caller's QUSDC under the intent. Only the depositor may lock, and only inside the intent's
    /// lock window: the same bounds an EIP-3009 authorization would enforce (`validAfter < now < lockDeadline`).
    function lock(Intent calldata intent) external nonReentrant returns (bytes32 id) {
        _validate(intent);
        if (msg.sender != intent.source.depositor) revert NotDepositor();
        if (block.timestamp <= intent.timing.validAfter || block.timestamp >= intent.timing.lockDeadline) {
            revert OutsideLockWindow();
        }
        id = IntentLib.id(intent);
        if (locks[id].status != Status.None) revert AlreadyExists();

        uint256 amount = intent.source.amountIn;
        uint256 newOpen = openAmount + amount;
        if (newOpen > maxOpen) revert OpenExposureExceeded();

        openAmount = newOpen;
        locks[id] = Lock({
            status: Status.Locked,
            amount: amount,
            fillerPayout: intent.route.fillerPayout,
            refundTo: intent.source.refundTo,
            maxRefundTip: intent.source.maxRefundTip,
            hashlock: intent.hashlock,
            expiry: intent.timing.srcExpiry
        });

        uint256 balanceBefore = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        if (token.balanceOf(address(this)) - balanceBefore != amount) revert UnexpectedBalance();

        emit Locked(id, intent.source.depositor, intent.route.filler, amount, intent.hashlock, intent.timing.srcExpiry);
    }

    /// @notice Redeem a lock with the secret the depositor revealed on the destination chain. Pays the filler named
    /// in the intent.
    function claim(bytes32 id, bytes32 secret) external nonReentrant {
        Lock storage l = locks[id];
        if (l.status != Status.Locked) revert NotLocked();
        if (block.timestamp >= l.expiry) revert Expired();
        if (IntentLib.hashSecret(secret) != l.hashlock) revert BadSecret();

        l.status = Status.Claimed;
        openAmount -= l.amount;
        token.safeTransfer(l.fillerPayout, l.amount);

        emit Claimed(id, secret, l.fillerPayout, l.amount);
    }

    /// @notice Return an expired lock to its depositor. Callable by anyone; a caller other than the refund recipient
    /// earns up to the tip the depositor authorized, so recovery never depends on Landfall's services.
    function refund(bytes32 id) external nonReentrant {
        Lock storage l = locks[id];
        if (l.status != Status.Locked) revert NotLocked();
        if (block.timestamp < l.expiry) revert NotExpired();

        l.status = Status.Refunded;
        openAmount -= l.amount;

        uint256 tip = msg.sender == l.refundTo ? 0 : _min(l.maxRefundTip, l.amount);
        uint256 toDepositor = l.amount - tip;
        token.safeTransfer(l.refundTo, toDepositor);
        if (tip != 0) token.safeTransfer(msg.sender, tip);

        emit Refunded(id, l.refundTo, toDepositor, msg.sender, tip);
    }

    function _validate(Intent calldata intent) private view {
        if (intent.version != IntentLib.VERSION) revert UnsupportedVersion();
        if (intent.route.srcChainId != block.chainid) revert WrongChain();
        if (intent.route.srcEscrow != address(this)) revert WrongEscrow();
        if (intent.source.token != address(token)) revert WrongToken();
        if (
            intent.route.fillerPayout == address(0) || intent.source.refundTo == address(0)
                || intent.source.depositor == address(0)
        ) revert ZeroAddress();
        if (intent.source.amountIn == 0 || intent.source.amountIn > maxAmount) revert AmountOutOfRange();
        if (intent.source.maxRefundTip > intent.source.amountIn) revert AmountOutOfRange();
        Windows.check(intent.timing, minClaimWindow, minSettlementGap);
        if (intent.timing.srcExpiry > block.timestamp + maxLockDuration) revert LockTooLong();
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
