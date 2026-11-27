// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {DepartEscrow} from "../../../src/source/DepartEscrow.sol";
import {Intent, IntentLib} from "../../../src/intent/Intent.sol";

import {IntentFixtures} from "../../utils/IntentFixtures.sol";

/// @notice B8: the reverse route's QIE leg against QIE mainnet state (forked): DepartEscrow over the real QUSDC, with
/// the Stage 1 caps it is deployed with. Only the QIE leg runs here; the Base leg is the same DestinationExecutor that
/// B1-style suites and the scenarios cover.
/// Run: QIE_RPC_URL=https://rpc1mainnet.qie.digital forge test --match-path 'test/fork/qie/*'
contract DepartEscrowQieForkTest is IntentFixtures {
    IERC20 internal constant QUSDC = IERC20(0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5);
    address internal constant BASE_USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    uint256 internal constant MAX_AMOUNT = 2e6;
    uint256 internal constant MAX_OPEN = 50e6;

    DepartEscrow internal escrow;
    Parties internal p;
    address internal baseExecutor;

    function setUp() public {
        uint256 forkBlock = vm.envOr("QIE_FORK_BLOCK", uint256(0));
        string memory rpc = vm.envOr("QIE_RPC_URL", string("https://rpc1mainnet.qie.digital"));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        assertEq(block.chainid, QIE_CHAIN_ID, "not a QIE fork");

        escrow = new DepartEscrow(QUSDC, MAX_AMOUNT, MAX_OPEN, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, MAX_LOCK_DURATION);
        baseExecutor = makeAddr("baseExecutor");
        p = _parties(makeAddr("depositor"));
        deal(address(QUSDC), p.depositor, 10e6);
    }

    function _depart(uint256 amount) internal view returns (Intent memory intent) {
        intent = _intent(p, address(escrow), address(QUSDC), baseExecutor, BASE_USDC, amount, block.timestamp);
        intent.route.srcChainId = QIE_CHAIN_ID;
        intent.route.dstChainId = BASE_CHAIN_ID;
        intent.timing.validAfter = block.timestamp - 1;
    }

    function _lock(Intent memory intent) internal returns (bytes32 id) {
        vm.startPrank(p.depositor);
        QUSDC.approve(address(escrow), intent.source.amountIn);
        id = escrow.lock(intent);
        vm.stopPrank();
    }

    function test_fork_lockThenClaim_movesRealQusdcExactly() public {
        Intent memory intent = _depart(MAX_AMOUNT);
        uint256 depositorBefore = QUSDC.balanceOf(p.depositor);
        bytes32 id = _lock(intent);
        assertEq(id, IntentLib.id(intent));
        assertEq(QUSDC.balanceOf(address(escrow)), MAX_AMOUNT);
        assertEq(QUSDC.balanceOf(p.depositor), depositorBefore - MAX_AMOUNT);
        assertEq(QUSDC.allowance(p.depositor, address(escrow)), 0, "the approval is used up exactly");
        assertEq(escrow.openAmount(), MAX_AMOUNT);

        uint256 payoutBefore = QUSDC.balanceOf(p.fillerPayout);
        vm.prank(makeAddr("anyRelayer"));
        escrow.claim(id, SECRET);
        assertEq(QUSDC.balanceOf(p.fillerPayout) - payoutBefore, MAX_AMOUNT);
        assertEq(QUSDC.balanceOf(address(escrow)), 0);
        assertEq(escrow.openAmount(), 0);
    }

    function test_fork_refundAfterExpiry_byAThirdParty_paysTheTipAndTheRest() public {
        Intent memory intent = _depart(1e6);
        bytes32 id = _lock(intent);
        vm.warp(intent.timing.srcExpiry);

        address keeper = makeAddr("keeper");
        uint256 refundBefore = QUSDC.balanceOf(p.refundTo);
        vm.prank(keeper);
        escrow.refund(id);
        uint256 tip = intent.source.maxRefundTip;
        assertEq(QUSDC.balanceOf(keeper), tip);
        assertEq(QUSDC.balanceOf(p.refundTo) - refundBefore, 1e6 - tip);
        assertEq(escrow.openAmount(), 0);
    }

    function test_fork_stage1Caps_andLockRulesHold() public {
        Intent memory tooBig = _depart(MAX_AMOUNT + 1);
        vm.startPrank(p.depositor);
        QUSDC.approve(address(escrow), tooBig.source.amountIn);
        vm.expectRevert(DepartEscrow.AmountOutOfRange.selector);
        escrow.lock(tooBig);
        vm.stopPrank();

        Intent memory intent = _depart(1e6);
        vm.prank(p.depositor);
        QUSDC.approve(address(escrow), 1e6);
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(DepartEscrow.NotDepositor.selector);
        escrow.lock(intent);

        vm.warp(intent.timing.lockDeadline);
        vm.prank(p.depositor);
        vm.expectRevert(DepartEscrow.OutsideLockWindow.selector);
        escrow.lock(intent);
    }

    function test_fork_withoutApproval_nothingMoves() public {
        Intent memory intent = _depart(1e6);
        uint256 before = QUSDC.balanceOf(p.depositor);
        vm.prank(p.depositor);
        vm.expectRevert();
        escrow.lock(intent);
        assertEq(QUSDC.balanceOf(p.depositor), before);
        assertEq(escrow.openAmount(), 0);
    }
}
