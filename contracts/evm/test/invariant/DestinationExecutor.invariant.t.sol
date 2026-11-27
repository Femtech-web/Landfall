// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DestinationExecutor} from "../../src/destination/DestinationExecutor.sol";
import {ActionKind, Intent, IntentLib} from "../../src/intent/Intent.sol";

import {IntentFixtures} from "../utils/IntentFixtures.sol";
import {GreedyAdapter, RevertingAdapter} from "../utils/HostileAdapters.sol";
import {MockQUSDC} from "../mocks/MockQUSDC.sol";
import {MockQieMetadata} from "../mocks/MockQieMetadata.sol";
import {SinkAdapter} from "../mocks/SinkAdapter.sol";

/// @notice Drives DestinationExecutor through random fills of every action kind, claims, refunds, QIE ID
/// re-pointing and time jumps. Every address a settlement could pay on the depositor's side is tracked, so the
/// handler can prove that settlement value never reaches the filler.
contract DestinationExecutorHandler is IntentFixtures {
    DestinationExecutor public immutable executor;
    MockQUSDC public immutable qusdc;
    MockQieMetadata public immutable freeIds;
    address[3] public adapters;
    address public immutable sink;

    Parties internal p;
    address public hijacker;
    Intent[] internal intents;
    mapping(bytes32 id => DestinationExecutor.Status) public lastStatus;

    uint256 public ghostFilled;
    uint256 public ghostSettled;
    uint256 public ghostRefunded;
    bool public illegalTransition;

    constructor(DestinationExecutor executor_, MockQUSDC qusdc_, MockQieMetadata freeIds_, address[3] memory adapters_, address sink_)
    {
        executor = executor_;
        qusdc = qusdc_;
        freeIds = freeIds_;
        adapters = adapters_;
        sink = sink_;
        p = _parties(makeAddr("depositor"));
        hijacker = makeAddr("hijacker");
        freeIds.set("bola.qie", p.recipient);
    }

    function filler() external view returns (address) {
        return p.filler;
    }

    function intentCount() external view returns (uint256) {
        return intents.length;
    }

    function intentId(uint256 i) external view returns (bytes32) {
        return IntentLib.id(intents[i]);
    }

    /// Every address settlement may pay on the depositor's side.
    function depositorSide() external view returns (address[5] memory) {
        return [p.recipient, p.fallbackRecipient, sink, adapters[1], hijacker];
    }

    function fill(uint256 kindSeed, uint256 amount, uint256 saltSeed) external {
        amount = bound(amount, 1e3, 10e6);
        Intent memory intent =
            _intent(p, address(1), address(2), address(executor), address(qusdc), amount, block.timestamp);
        intent.salt = keccak256(abi.encode(saltSeed, intents.length));

        uint256 kind = kindSeed % 3;
        if (kind == 1) {
            intent.action.kind = ActionKind.Pay;
            intent.action.name = "bola.qie";
        } else if (kind == 2) {
            intent.action.kind = ActionKind.Action;
            intent.action.recipient = address(0);
            intent.action.adapter = adapters[kindSeed % adapters.length];
            intent.action.dataHash = keccak256("");
            intent.action.gasLimit = 200_000;
        }

        qusdc.mint(p.filler, intent.destination.amountOut);
        vm.deal(p.filler, p.filler.balance + intent.destination.claimantGas + intent.destination.gasDrop);
        vm.startPrank(p.filler);
        qusdc.approve(address(executor), intent.destination.amountOut);
        executor.fill{value: intent.destination.claimantGas + intent.destination.gasDrop}(intent, "");
        vm.stopPrank();

        intents.push(intent);
        lastStatus[IntentLib.id(intent)] = DestinationExecutor.Status.Filled;
        ghostFilled += intent.destination.amountOut;
    }

    function claim(uint256 idSeed, bool correctSecret) external {
        if (intents.length == 0) return;
        Intent memory intent = intents[idSeed % intents.length];
        try executor.claim(intent, correctSecret ? SECRET : keccak256("wrong")) {
            ghostSettled += intent.destination.amountOut;
        } catch {}
        _checkTransition(IntentLib.id(intent));
    }

    function refund(uint256 idSeed) external {
        if (intents.length == 0) return;
        Intent memory intent = intents[idSeed % intents.length];
        bytes32 id = IntentLib.id(intent);
        try executor.refund(id) {
            ghostRefunded += intent.destination.amountOut;
        } catch {}
        _checkTransition(id);
    }

    function repointName(bool toHijacker) external {
        freeIds.set("bola.qie", toHijacker ? hijacker : p.recipient);
    }

    function warp(uint256 seconds_) external {
        vm.warp(block.timestamp + bound(seconds_, 0, 30 minutes));
    }

    function _checkTransition(bytes32 id) private {
        (DestinationExecutor.Status now_,,,,,) = executor.fills(id);
        DestinationExecutor.Status before = lastStatus[id];
        if (now_ != before && before != DestinationExecutor.Status.Filled) illegalTransition = true;
        if (now_ == DestinationExecutor.Status.None) illegalTransition = true;
        lastStatus[id] = now_;
    }
}

contract DestinationExecutorInvariantTest is IntentFixtures {
    DestinationExecutor internal executor;
    MockQUSDC internal qusdc;
    DestinationExecutorHandler internal handler;
    address[3] internal adapters;

    function setUp() public {
        vm.chainId(QIE_CHAIN_ID);
        qusdc = new MockQUSDC();
        MockQieMetadata freeIds = new MockQieMetadata(false);
        MockQieMetadata paidIds = new MockQieMetadata(true);
        address sink = makeAddr("applicationTreasury");
        adapters = [
            address(new SinkAdapter(qusdc, sink)),
            address(new GreedyAdapter(qusdc)),
            address(new RevertingAdapter())
        ];
        address[] memory list = new address[](3);
        for (uint256 i; i < 3; ++i) {
            list[i] = adapters[i];
        }
        executor = new DestinationExecutor(qusdc, freeIds, paidIds, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, list);
        handler = new DestinationExecutorHandler(executor, qusdc, freeIds, adapters, sink);
        targetContract(address(handler));
    }

    /// I6: the executor holds exactly the QUSDC of fills still open, and the native gas drops they owe.
    function invariant_I6_conservation() public view {
        uint256 openQusdc;
        uint256 openNative;
        for (uint256 i; i < handler.intentCount(); ++i) {
            (DestinationExecutor.Status status,, uint256 amountOut, uint256 gasDrop,,) =
                executor.fills(handler.intentId(i));
            if (status == DestinationExecutor.Status.Filled) {
                openQusdc += amountOut;
                openNative += gasDrop;
            }
        }
        assertEq(qusdc.balanceOf(address(executor)), openQusdc);
        assertEq(address(executor).balance, openNative);
        assertEq(openQusdc, handler.ghostFilled() - handler.ghostSettled() - handler.ghostRefunded());
    }

    /// I7: fills move None -> Filled -> {Settled | Expired} at most once.
    function invariant_I7_terminality() public view {
        assertFalse(handler.illegalTransition());
    }

    /// I8: everything settled went to the depositor's side, exactly; the filler only ever regains refunds.
    function invariant_I8_settlementNeverPaysTheFiller() public view {
        address[5] memory side = handler.depositorSide();
        uint256 received;
        for (uint256 i; i < side.length; ++i) {
            received += qusdc.balanceOf(side[i]);
        }
        assertEq(received, handler.ghostSettled());
        assertEq(qusdc.balanceOf(handler.filler()), handler.ghostRefunded());
    }

    /// I12: no allowance to any adapter survives a settlement.
    function invariant_I12_allowanceHygiene() public view {
        for (uint256 i; i < adapters.length; ++i) {
            assertEq(qusdc.allowance(address(executor), adapters[i]), 0);
        }
    }
}
