// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IActionAdapter} from "../interfaces/IActionAdapter.sol";
import {IQieMetadata} from "../interfaces/IQieMetadata.sol";
import {ActionKind, Intent, IntentLib} from "../intent/Intent.sol";
import {Windows} from "../intent/Windows.sol";
import {QieNames} from "./QieNames.sol";

/// @title DestinationExecutor
/// @notice The QIE leg of a Landfall intent. The designated filler escrows the QUSDC (and funds the depositor's
/// ephemeral claim key with gas); revealing the secret settles it.
///
/// Settlement is unconditional by design: once the secret is valid and the claim window is open, `claim` cannot
/// be made to revert by the recipient, the QIE ID resolution or the action adapter. The intent is either
/// executed or its QUSDC is delivered to the depositor's fallback recipient ("execute or deliver"). This matters
/// because revealing the secret lets the filler redeem the source chain; a claim that could revert after
/// revealing it would let the filler take the depositor's funds without delivering anything.
///
/// The only conditions under which `claim` reverts are a wrong secret, a closed window, or a caller that supplies
/// less gas than settlement needs (`requiredClaimGas`). In that last case the secret is public and anyone may
/// resubmit with enough gas until the window closes; starving settlement never selects the fallback path.
contract DestinationExecutor is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Filled,
        Settled,
        Expired
    }

    enum Outcome {
        None,
        Executed,
        RecipientChanged,
        NameNotResolved,
        ActionFailed
    }

    struct Fill {
        Status status;
        address filler;
        uint256 amountOut;
        uint256 gasDrop;
        uint256 expiry;
        bytes32 hashlock;
    }

    /// Gas kept for transfers, allowance resets, the native push and events around the external calls.
    uint256 public constant SETTLE_RESERVE = 150_000;
    /// Gas forwarded when pushing native QIE; a recipient that needs more can pull it from `unsentNative`.
    uint256 public constant NATIVE_PUSH_GAS = 30_000;

    IERC20 public immutable token;
    IQieMetadata public immutable freeIds;
    IQieMetadata public immutable paidIds;
    uint256 public immutable minClaimWindow;
    uint256 public immutable minSettlementGap;

    mapping(address adapter => bool) public isAdapter;
    mapping(bytes32 id => Fill) public fills;
    mapping(bytes32 id => bytes) public actionData;
    mapping(address account => uint256) public unsentNative;

    event Filled(bytes32 indexed id, address indexed filler, uint256 amountOut, uint256 gasDrop, uint256 expiry);
    event SecretRevealed(bytes32 indexed id, bytes32 secret);
    event Settled(bytes32 indexed id, Outcome outcome, address indexed payee, uint256 delivered, uint256 residual);
    event FillRefunded(bytes32 indexed id, address indexed filler, uint256 amountOut, uint256 gasDrop);
    event NativeHeld(address indexed account, uint256 amount);

    error WrongChain();
    error WrongExecutor();
    error WrongToken();
    error UnsupportedVersion();
    error NotFiller();
    error FillClosed();
    error AlreadyExists();
    error BadValue();
    error BadAction();
    error ZeroAddress();
    error NotFilled();
    error BadSecret();
    error ClaimClosed();
    error NotExpired();
    error InsufficientGas();
    error UnexpectedBalance();
    error NativeTransferFailed();

    constructor(
        IERC20 token_,
        IQieMetadata freeIds_,
        IQieMetadata paidIds_,
        uint256 minClaimWindow_,
        uint256 minSettlementGap_,
        address[] memory adapters
    ) {
        if (address(token_) == address(0) || address(freeIds_) == address(0) || address(paidIds_) == address(0)) {
            revert ZeroAddress();
        }
        token = token_;
        freeIds = freeIds_;
        paidIds = paidIds_;
        minClaimWindow = minClaimWindow_;
        minSettlementGap = minSettlementGap_;
        for (uint256 i; i < adapters.length; ++i) {
            isAdapter[adapters[i]] = true;
        }
    }

    /// @notice Escrow the destination leg. Only the filler named in the intent may fill, and `msg.value` must be
    /// exactly the claim gas (forwarded to the depositor's ephemeral claimant now) plus the gas drop (held until
    /// settlement).
    function fill(Intent calldata intent, bytes calldata data) external payable nonReentrant returns (bytes32 id) {
        _validate(intent, data);
        if (msg.sender != intent.route.filler) revert NotFiller();
        if (block.timestamp > intent.timing.fillDeadline) revert FillClosed();
        if (msg.value != intent.destination.claimantGas + intent.destination.gasDrop) revert BadValue();

        id = IntentLib.id(intent);
        if (fills[id].status != Status.None) revert AlreadyExists();

        fills[id] = Fill({
            status: Status.Filled,
            filler: msg.sender,
            amountOut: intent.destination.amountOut,
            gasDrop: intent.destination.gasDrop,
            expiry: intent.timing.dstExpiry,
            hashlock: intent.hashlock
        });
        if (data.length != 0) actionData[id] = data;

        uint256 balanceBefore = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), intent.destination.amountOut);
        if (token.balanceOf(address(this)) - balanceBefore != intent.destination.amountOut) {
            revert UnexpectedBalance();
        }

        if (intent.destination.claimantGas != 0) {
            (bool ok,) = intent.destination.claimant.call{value: intent.destination.claimantGas}("");
            if (!ok) revert NativeTransferFailed();
        }

        emit Filled(id, msg.sender, intent.destination.amountOut, intent.destination.gasDrop, intent.timing.dstExpiry);
    }

    /// @notice Settle with the depositor's secret. Callable by anyone; the outputs are fixed by the intent.
    function claim(Intent calldata intent, bytes32 secret) external nonReentrant returns (Outcome outcome) {
        bytes32 id = IntentLib.id(intent);
        Fill storage f = fills[id];
        if (f.status != Status.Filled) revert NotFilled();
        if (block.timestamp > f.expiry) revert ClaimClosed();
        if (IntentLib.hashSecret(secret) != f.hashlock) revert BadSecret();
        if (gasleft() < requiredClaimGas(intent)) revert InsufficientGas();

        f.status = Status.Settled;
        emit SecretRevealed(id, secret);

        address payee;
        uint256 delivered;
        uint256 residual;
        (outcome, payee, delivered, residual) = _settle(id, intent, f.amountOut);

        _sendNative(intent.destination.gasDropTo, f.gasDrop);
        emit Settled(id, outcome, payee, delivered, residual);
    }

    /// @notice The gas `claim` must have left after its checks for settlement to take the intended path.
    /// EIP-150 forwards at most 63/64 of the remaining gas to a call, hence the 64/63 factors.
    function requiredClaimGas(Intent calldata intent) public pure returns (uint256) {
        ActionKind kind = intent.action.kind;
        if (kind == ActionKind.Pay) return SETTLE_RESERVE + (2 * QieNames.LOOKUP_GAS * 64) / 63;
        if (kind == ActionKind.Action) return SETTLE_RESERVE + (intent.action.gasLimit * 64) / 63;
        return SETTLE_RESERVE;
    }

    /// @notice Return an unclaimed fill to its filler once the claim window has closed. Callable by anyone.
    function refund(bytes32 id) external nonReentrant {
        Fill storage f = fills[id];
        if (f.status != Status.Filled) revert NotFilled();
        if (block.timestamp <= f.expiry) revert NotExpired();

        f.status = Status.Expired;
        delete actionData[id];
        token.safeTransfer(f.filler, f.amountOut);
        _sendNative(f.filler, f.gasDrop);

        emit FillRefunded(id, f.filler, f.amountOut, f.gasDrop);
    }

    /// @notice Withdraw native QIE that could not be pushed (a gas drop to a contract that rejects transfers).
    function withdrawNative() external nonReentrant {
        uint256 amount = unsentNative[msg.sender];
        unsentNative[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
    }

    /// @notice What settling this intent would do now, without the secret. The widget calls this before
    /// revealing, so a depositor who wants "execute or refund" can decline to reveal when it would fall back.
    function preview(Intent calldata intent, bytes calldata data)
        external
        view
        returns (Outcome outcome, address payee, uint256 spend)
    {
        uint256 amount = intent.destination.amountOut;
        ActionKind kind = intent.action.kind;
        address fallbackTo = intent.destination.fallbackRecipient;

        if (kind == ActionKind.Arrive) return (Outcome.Executed, intent.action.recipient, amount);
        if (kind == ActionKind.Pay) {
            (bool found, address resolved) = QieNames.resolve(freeIds, paidIds, intent.action.name);
            if (!found) return (Outcome.NameNotResolved, fallbackTo, amount);
            if (resolved != intent.action.recipient) return (Outcome.RecipientChanged, fallbackTo, amount);
            return (Outcome.Executed, resolved, amount);
        }
        if (!isAdapter[intent.action.adapter] || keccak256(data) != intent.action.dataHash) {
            return (Outcome.ActionFailed, fallbackTo, amount);
        }
        try IActionAdapter(intent.action.adapter).preview(amount, data) returns (bool ok, uint256 willSpend) {
            if (!ok || willSpend > amount) return (Outcome.ActionFailed, fallbackTo, amount);
            return (Outcome.Executed, intent.action.adapter, willSpend);
        } catch {
            return (Outcome.ActionFailed, fallbackTo, amount);
        }
    }

    function _settle(bytes32 id, Intent calldata intent, uint256 amount)
        private
        returns (Outcome outcome, address payee, uint256 delivered, uint256 residual)
    {
        ActionKind kind = intent.action.kind;
        address fallbackTo = intent.destination.fallbackRecipient;

        if (kind == ActionKind.Arrive) {
            token.safeTransfer(intent.action.recipient, amount);
            return (Outcome.Executed, intent.action.recipient, amount, 0);
        }

        if (kind == ActionKind.Pay) {
            (bool found, address resolved) = QieNames.resolve(freeIds, paidIds, intent.action.name);
            if (!found) outcome = Outcome.NameNotResolved;
            else if (resolved != intent.action.recipient) outcome = Outcome.RecipientChanged;
            else outcome = Outcome.Executed;
            payee = outcome == Outcome.Executed ? resolved : fallbackTo;
            token.safeTransfer(payee, amount);
            return (outcome, payee, amount, 0);
        }

        return _execute(id, intent, amount, fallbackTo);
    }

    function _execute(bytes32 id, Intent calldata intent, uint256 amount, address fallbackTo)
        private
        returns (Outcome outcome, address payee, uint256 delivered, uint256 residual)
    {
        address adapter = intent.action.adapter;
        uint256 gasLimit = intent.action.gasLimit;

        bytes memory callData = abi.encodeCall(IActionAdapter.execute, (id, amount, actionData[id]));
        delete actionData[id];

        uint256 balanceBefore = token.balanceOf(address(this));
        token.forceApprove(adapter, amount);
        bool success = _callIgnoringReturnData(adapter, gasLimit, callData);
        token.forceApprove(adapter, 0);
        uint256 balanceAfter = token.balanceOf(address(this));

        // The allowance caps what the adapter can pull at `amount`; an adapter that sends tokens back cannot make
        // this underflow and block settlement.
        delivered = balanceAfter < balanceBefore ? balanceBefore - balanceAfter : 0;
        residual = amount - delivered;
        if (residual != 0) token.safeTransfer(fallbackTo, residual);

        outcome = success ? Outcome.Executed : Outcome.ActionFailed;
        payee = success ? adapter : fallbackTo;
    }

    /// Low-level call that never copies return data, so an adapter cannot exhaust settlement gas with a return bomb.
    function _callIgnoringReturnData(address target, uint256 gasLimit, bytes memory data)
        private
        returns (bool success)
    {
        assembly ("memory-safe") {
            success := call(gasLimit, target, 0, add(data, 0x20), mload(data), 0, 0)
        }
    }

    function _sendNative(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount, gas: NATIVE_PUSH_GAS}("");
        if (!ok) {
            unsentNative[to] += amount;
            emit NativeHeld(to, amount);
        }
    }

    function _validate(Intent calldata intent, bytes calldata data) private view {
        if (intent.version != IntentLib.VERSION) revert UnsupportedVersion();
        if (intent.route.dstChainId != block.chainid) revert WrongChain();
        if (intent.route.dstExecutor != address(this)) revert WrongExecutor();
        if (intent.destination.token != address(token)) revert WrongToken();
        if (intent.destination.fallbackRecipient == address(0) || intent.destination.gasDropTo == address(0)) {
            revert ZeroAddress();
        }
        if (intent.destination.claimantGas != 0 && intent.destination.claimant == address(0)) revert ZeroAddress();
        Windows.check(intent.timing, minClaimWindow, minSettlementGap);

        ActionKind kind = intent.action.kind;
        if (kind == ActionKind.Action) {
            if (!isAdapter[intent.action.adapter] || keccak256(data) != intent.action.dataHash) revert BadAction();
        } else {
            if (data.length != 0 || intent.action.recipient == address(0)) revert BadAction();
            if (kind == ActionKind.Pay && bytes(intent.action.name).length == 0) revert BadAction();
        }
    }
}
