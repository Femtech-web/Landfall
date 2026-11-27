// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {DepartEscrow} from "../../src/source/DepartEscrow.sol";
import {DestinationExecutor} from "../../src/destination/DestinationExecutor.sol";
import {NoNames} from "../../src/destination/NoNames.sol";
import {ActionKind, Intent, IntentLib} from "../../src/intent/Intent.sol";
import {IQieMetadata} from "../../src/interfaces/IQieMetadata.sol";

import {IntentFixtures} from "../utils/IntentFixtures.sol";
import {MockUSDC} from "../mocks/MockUSDC.sol";
import {MockQUSDC} from "../mocks/MockQUSDC.sol";

/// @notice The protocol run in reverse: QUSDC locked on QIE in a DepartEscrow, USDC delivered on Base by the same
/// DestinationExecutor that serves QIE, deployed there with USDC and no names. Both legs on one EVM, switching
/// `block.chainid` per call.
contract DepartScenarioTest is IntentFixtures {
    uint256 internal constant AMOUNT = 10e6;

    MockQUSDC internal qusdc;
    MockUSDC internal usdc;
    DepartEscrow internal escrow;
    DestinationExecutor internal executor;
    Parties internal p;

    function setUp() public {
        _onQie();
        qusdc = new MockQUSDC();
        escrow = new DepartEscrow(IERC20(address(qusdc)), 100e6, 1_000e6, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, MAX_LOCK_DURATION);

        _onBase();
        usdc = new MockUSDC();
        NoNames none = new NoNames();
        executor = new DestinationExecutor(IERC20(address(usdc)), IQieMetadata(address(none)), IQieMetadata(address(none)), MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, new address[](0));

        p = _parties(makeAddr("depositor"));
        qusdc.mint(p.depositor, 100e6);
        usdc.mint(p.filler, 1_000e6);
        vm.deal(p.filler, 10 ether);
        vm.prank(p.filler);
        usdc.approve(address(executor), type(uint256).max);
    }

    function _onBase() internal {
        vm.chainId(BASE_CHAIN_ID);
    }

    function _onQie() internal {
        vm.chainId(QIE_CHAIN_ID);
    }

    /// An Arrive from QIE to Base: the fixture's intent with the two chains swapped.
    function _depart() internal view returns (Intent memory intent) {
        intent = _intent(p, address(escrow), address(qusdc), address(executor), address(usdc), AMOUNT, block.timestamp);
        intent.route.srcChainId = QIE_CHAIN_ID;
        intent.route.dstChainId = BASE_CHAIN_ID;
        intent.timing.validAfter = block.timestamp - 1;
    }

    function _lock(Intent memory intent) internal returns (bytes32 id) {
        _onQie();
        vm.startPrank(p.depositor);
        qusdc.approve(address(escrow), intent.source.amountIn);
        id = escrow.lock(intent);
        vm.stopPrank();
    }

    function _fill(Intent memory intent) internal {
        _onBase();
        vm.prank(p.filler);
        executor.fill{value: intent.destination.claimantGas + intent.destination.gasDrop}(intent, "");
    }

    function test_depart_endToEnd_qusdcOnQieBecomesUsdcOnBase() public {
        Intent memory intent = _depart();
        bytes32 id = _lock(intent);
        assertEq(qusdc.balanceOf(address(escrow)), AMOUNT);

        _fill(intent);
        _onBase();
        vm.prank(p.claimant);
        assertEq(uint8(executor.claim(intent, SECRET)), uint8(DestinationExecutor.Outcome.Executed));
        assertEq(usdc.balanceOf(p.recipient), intent.destination.amountOut);
        assertEq(p.fallbackRecipient.balance, intent.destination.gasDrop, "ETH for gas on Base reaches its recipient");

        _onQie();
        vm.prank(p.filler);
        escrow.claim(id, SECRET);
        assertEq(qusdc.balanceOf(p.fillerPayout), AMOUNT);
        assertEq(escrow.openAmount(), 0);
    }

    function test_depart_onlyTheDepositorLocks_andOnlyInsideTheLockWindow() public {
        Intent memory intent = _depart();
        _onQie();
        vm.prank(p.depositor);
        qusdc.approve(address(escrow), AMOUNT);

        vm.prank(makeAddr("stranger"));
        vm.expectRevert(DepartEscrow.NotDepositor.selector);
        escrow.lock(intent);

        vm.warp(intent.timing.lockDeadline);
        vm.prank(p.depositor);
        vm.expectRevert(DepartEscrow.OutsideLockWindow.selector);
        escrow.lock(intent);
    }

    function test_depart_cannotBeLockedTwice() public {
        Intent memory intent = _depart();
        _lock(intent);
        vm.startPrank(p.depositor);
        qusdc.approve(address(escrow), AMOUNT);
        vm.expectRevert(DepartEscrow.AlreadyExists.selector);
        escrow.lock(intent);
        vm.stopPrank();
    }

    function test_depart_noFill_refundsTheDepositorAfterExpiry_withTheTip() public {
        Intent memory intent = _depart();
        bytes32 id = _lock(intent);
        _onQie();
        vm.expectRevert(DepartEscrow.NotExpired.selector);
        escrow.refund(id);

        vm.warp(intent.timing.srcExpiry);
        address keeper = makeAddr("keeper");
        vm.prank(keeper);
        escrow.refund(id);
        assertEq(qusdc.balanceOf(p.depositor), 100e6 - intent.source.maxRefundTip);
        assertEq(qusdc.balanceOf(keeper), intent.source.maxRefundTip);
    }

    function test_depart_filledButNeverRevealed_bothLegsUnwind() public {
        Intent memory intent = _depart();
        bytes32 id = _lock(intent);
        _fill(intent);

        _onBase();
        vm.warp(intent.timing.dstExpiry + 1);
        uint256 before = usdc.balanceOf(p.filler);
        executor.refund(IntentLib.id(intent));
        assertEq(usdc.balanceOf(p.filler) - before, intent.destination.amountOut);

        _onQie();
        vm.warp(intent.timing.srcExpiry);
        vm.prank(p.depositor);
        escrow.refund(id);
        assertEq(qusdc.balanceOf(p.depositor), 100e6, "the depositor refunding themselves pays no tip");
    }

    function test_depart_wrongSecretAndLateClaimAreRefused() public {
        Intent memory intent = _depart();
        bytes32 id = _lock(intent);
        _onQie();
        vm.expectRevert(DepartEscrow.BadSecret.selector);
        escrow.claim(id, keccak256("wrong"));
        vm.warp(intent.timing.srcExpiry);
        vm.expectRevert(DepartEscrow.Expired.selector);
        escrow.claim(id, SECRET);
    }

    function test_depart_aPayIntentOutsideQieDeliversToItsFallback() public {
        Intent memory intent = _depart();
        intent.action.kind = ActionKind.Pay;
        intent.action.name = "bola.qie";
        _lock(intent);
        _fill(intent);
        _onBase();
        vm.prank(p.claimant);
        assertEq(uint8(executor.claim(intent, SECRET)), uint8(DestinationExecutor.Outcome.NameNotResolved));
        assertEq(usdc.balanceOf(p.fallbackRecipient), intent.destination.amountOut);
    }
}
