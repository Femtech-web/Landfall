// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SourceEscrow} from "../../src/source/SourceEscrow.sol";
import {DestinationExecutor} from "../../src/destination/DestinationExecutor.sol";
import {IERC3009} from "../../src/interfaces/IERC3009.sol";
import {ActionKind, Intent, IntentLib} from "../../src/intent/Intent.sol";

import {IntentFixtures} from "../utils/IntentFixtures.sol";
import {RevertingAdapter} from "../utils/HostileAdapters.sol";
import {MockUSDC} from "../mocks/MockUSDC.sol";
import {MockQUSDC} from "../mocks/MockQUSDC.sol";
import {MockQieMetadata} from "../mocks/MockQieMetadata.sol";
import {SinkAdapter} from "../mocks/SinkAdapter.sol";

/// @notice Both legs of the protocol on one EVM, switching `block.chainid` between Base and QIE per call. Each test
/// exercises a guarantee (or a stated condition of one) in docs/security/settlement-guarantees.md. Tests named
/// `..._Unsafe` show the loss that occurs when a condition is violated: they prove the condition is load-bearing.
contract CrossChainScenarioTest is IntentFixtures {
    uint256 internal constant REVEAL_MARGIN = 5 minutes;
    uint256 internal constant AMOUNT = 10e6;

    MockUSDC internal usdc;
    MockQUSDC internal qusdc;
    MockQieMetadata internal freeIds;
    MockQieMetadata internal paidIds;
    SourceEscrow internal escrow;
    DestinationExecutor internal executor;
    SinkAdapter internal sinkAdapter;
    RevertingAdapter internal reverting;

    uint256 internal depositorKey;
    address internal depositor;
    address internal sink;
    Parties internal p;

    function setUp() public {
        _onBase();
        usdc = new MockUSDC();
        escrow = new SourceEscrow(
            IERC3009(address(usdc)), 100e6, 1_000e6, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, MAX_LOCK_DURATION
        );

        _onQie();
        qusdc = new MockQUSDC();
        freeIds = new MockQieMetadata(false);
        paidIds = new MockQieMetadata(true);
        sink = makeAddr("applicationTreasury");
        sinkAdapter = new SinkAdapter(qusdc, sink);
        reverting = new RevertingAdapter();
        address[] memory adapters = new address[](2);
        adapters[0] = address(sinkAdapter);
        adapters[1] = address(reverting);
        executor = new DestinationExecutor(qusdc, freeIds, paidIds, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, adapters);

        (depositor, depositorKey) = makeAddrAndKey("depositor");
        p = _parties(depositor);
        usdc.mint(depositor, 100e6);
        qusdc.mint(p.filler, 1_000e6);
        vm.deal(p.filler, 10 ether);
        vm.prank(p.filler);
        qusdc.approve(address(executor), type(uint256).max);
        freeIds.set("bola.qie", p.recipient);
    }

    // ---------------------------------------------------------------- protocol steps

    function _onBase() internal {
        vm.chainId(BASE_CHAIN_ID);
    }

    function _onQie() internal {
        vm.chainId(QIE_CHAIN_ID);
    }

    function _arrive() internal view returns (Intent memory) {
        return _intent(p, address(escrow), address(usdc), address(executor), address(qusdc), AMOUNT, block.timestamp);
    }

    function _payName(string memory name, address bound) internal view returns (Intent memory intent) {
        intent = _arrive();
        intent.action.kind = ActionKind.Pay;
        intent.action.name = name;
        intent.action.recipient = bound;
    }

    function _action(address adapter) internal view returns (Intent memory intent) {
        intent = _arrive();
        intent.action.kind = ActionKind.Action;
        intent.action.recipient = address(0);
        intent.action.adapter = adapter;
        intent.action.dataHash = keccak256("");
        intent.action.gasLimit = 200_000;
    }

    function _lock(Intent memory intent) internal returns (bytes32 id) {
        _onBase();
        bytes memory sig = _signIntent(depositorKey, IERC3009(address(usdc)), intent);
        vm.prank(makeAddr("relayer"));
        id = escrow.lock(intent, sig);
    }

    function _fill(Intent memory intent) internal {
        _onQie();
        vm.prank(p.filler);
        executor.fill{value: intent.destination.claimantGas + intent.destination.gasDrop}(intent, "");
    }

    /// The SDK's reveal rule: reveal only against a matching fill, before `dstExpiry - REVEAL_MARGIN`, and only when
    /// the depositor accepts the previewed outcome. The real implementation lives in the SDK and is tested there with
    /// these same cases; this models it so the protocol scenarios can be stated end to end.
    function _clientMayReveal(Intent memory intent, bool acceptFallback) internal returns (bool) {
        _onQie();
        (DestinationExecutor.Status status,,,,,) = executor.fills(IntentLib.id(intent));
        if (status != DestinationExecutor.Status.Filled) return false;
        if (block.timestamp > intent.timing.dstExpiry - REVEAL_MARGIN) return false;
        (DestinationExecutor.Outcome outcome,,) = executor.preview(intent, "");
        return outcome == DestinationExecutor.Outcome.Executed || acceptFallback;
    }

    function _reveal(Intent memory intent) internal returns (DestinationExecutor.Outcome) {
        _onQie();
        vm.prank(p.claimant);
        return executor.claim(intent, SECRET);
    }

    function _fillerRedeems(bytes32 id) internal {
        _onBase();
        vm.prank(p.filler);
        escrow.claim(id, SECRET);
    }

    // ---------------------------------------------------------------- happy paths

    function test_arrive_endToEnd() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);
        assertTrue(_clientMayReveal(intent, false));
        assertEq(uint8(_reveal(intent)), uint8(DestinationExecutor.Outcome.Executed));
        _fillerRedeems(id);

        assertEq(usdc.balanceOf(depositor), 100e6 - AMOUNT, "depositor paid on Base");
        assertEq(qusdc.balanceOf(p.recipient), intent.destination.amountOut, "recipient credited on QIE");
        assertEq(usdc.balanceOf(p.fillerPayout), AMOUNT, "filler repaid on Base");
        assertEq(p.claimant.balance, intent.destination.claimantGas, "claim key was funded by the fill");
        assertEq(p.fallbackRecipient.balance, intent.destination.gasDrop, "gas drop arrived");
    }

    function test_payName_endToEnd() public {
        Intent memory intent = _payName("bola.qie", p.recipient);
        bytes32 id = _lock(intent);
        _fill(intent);
        assertTrue(_clientMayReveal(intent, false));
        assertEq(uint8(_reveal(intent)), uint8(DestinationExecutor.Outcome.Executed));
        _fillerRedeems(id);
        assertEq(qusdc.balanceOf(p.recipient), intent.destination.amountOut);
    }

    function test_applicationAction_endToEnd() public {
        Intent memory intent = _action(address(sinkAdapter));
        bytes32 id = _lock(intent);
        _fill(intent);
        assertTrue(_clientMayReveal(intent, false));
        assertEq(uint8(_reveal(intent)), uint8(DestinationExecutor.Outcome.Executed));
        _fillerRedeems(id);
        assertEq(qusdc.balanceOf(sink), intent.destination.amountOut, "application received the payment");
    }

    // ---------------------------------------------------------------- G2: the depositor never reveals

    function test_G2_noFill_depositorWithholdsSecretAndIsRefunded() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        assertFalse(_clientMayReveal(intent, true), "no fill, no reveal");

        _onBase();
        vm.prank(p.filler);
        vm.expectRevert(SourceEscrow.BadSecret.selector);
        escrow.claim(id, keccak256("guess"));

        vm.warp(intent.timing.srcExpiry);
        vm.prank(makeAddr("anyRefunder"));
        escrow.refund(id);
        assertEq(usdc.balanceOf(depositor), 100e6 - intent.source.maxRefundTip, "whole except the authorized tip");
    }

    function test_G2_fillArrivesTooLate_isRejectedAndDepositorRefunded() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        vm.warp(intent.timing.fillDeadline + 1);

        _onQie();
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.FillClosed.selector);
        executor.fill{value: intent.destination.claimantGas + intent.destination.gasDrop}(intent, "");

        vm.warp(intent.timing.srcExpiry);
        _onBase();
        vm.prank(depositor);
        escrow.refund(id);
        assertEq(usdc.balanceOf(depositor), 100e6);
    }

    // ---------------------------------------------------------------- G3: execute or deliver

    function test_G3_actionFailsAfterReveal_deliversToFallback() public {
        Intent memory intent = _action(address(reverting));
        bytes32 id = _lock(intent);
        _fill(intent);
        assertTrue(_clientMayReveal(intent, true), "depositor accepted delivery as an outcome");
        assertEq(uint8(_reveal(intent)), uint8(DestinationExecutor.Outcome.ActionFailed));
        _fillerRedeems(id);
        assertEq(qusdc.balanceOf(p.fallbackRecipient), intent.destination.amountOut, "value delivered on QIE");
    }

    /// "Execute or refund" by choice: preview shows the action would fail, the depositor declines, both sides unwind.
    function test_G3_previewWarns_depositorDeclines_bothLegsUnwind() public {
        Intent memory intent = _action(address(reverting));
        bytes32 id = _lock(intent);
        _fill(intent);
        assertFalse(_clientMayReveal(intent, false));

        vm.warp(intent.timing.dstExpiry + 1);
        _onQie();
        executor.refund(IntentLib.id(intent));
        vm.warp(intent.timing.srcExpiry);
        _onBase();
        vm.prank(depositor);
        escrow.refund(id);

        assertEq(usdc.balanceOf(depositor), 100e6, "depositor whole on Base");
        assertEq(qusdc.balanceOf(p.filler), 1_000e6, "filler whole on QIE");
    }

    function test_G3_nameRepointedAfterSigning_neverPaysTheNewAddress() public {
        Intent memory intent = _payName("bola.qie", p.recipient);
        bytes32 id = _lock(intent);
        _fill(intent);
        address hijacker = makeAddr("hijacker");
        freeIds.set("bola.qie", hijacker);

        assertFalse(_clientMayReveal(intent, false), "preview shows the change");
        assertTrue(_clientMayReveal(intent, true));
        assertEq(uint8(_reveal(intent)), uint8(DestinationExecutor.Outcome.RecipientChanged));
        _fillerRedeems(id);
        assertEq(qusdc.balanceOf(hijacker), 0);
        assertEq(qusdc.balanceOf(p.fallbackRecipient), intent.destination.amountOut);
    }

    /// A front-runner who copies the secret from the mempool can only execute the same fixed outputs.
    function test_G3_frontRunnerWithTheSecret_cannotRedirect() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);

        _onQie();
        vm.prank(makeAddr("mempoolWatcher"));
        executor.claim(intent, SECRET);
        assertEq(qusdc.balanceOf(p.recipient), intent.destination.amountOut);

        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.NotFilled.selector);
        executor.claim(intent, SECRET);
        _fillerRedeems(id);
    }

    // ---------------------------------------------------------------- timing boundaries (G5.1, G6)

    /// Revealing at the last valid second still leaves the filler the full settlement gap on Base.
    function test_G6_revealAtDstExpiry_fillerRedeemsBeforeSrcExpiry() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);

        vm.warp(intent.timing.dstExpiry);
        _reveal(intent);
        vm.warp(intent.timing.srcExpiry - 1);
        _fillerRedeems(id);
        assertEq(usdc.balanceOf(p.fillerPayout), AMOUNT);
        assertGe(intent.timing.srcExpiry - intent.timing.dstExpiry, MIN_SETTLEMENT_GAP);
    }

    function test_boundaries_areExactAndNonOverlapping() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);
        bytes32 fillId = IntentLib.id(intent);

        _onQie();
        vm.warp(intent.timing.dstExpiry);
        vm.expectRevert(DestinationExecutor.NotExpired.selector);
        executor.refund(fillId);
        vm.warp(intent.timing.dstExpiry + 1);
        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.ClaimClosed.selector);
        executor.claim(intent, SECRET);

        _onBase();
        vm.warp(intent.timing.srcExpiry - 1);
        vm.expectRevert(SourceEscrow.NotExpired.selector);
        escrow.refund(id);
        vm.warp(intent.timing.srcExpiry);
        vm.prank(p.filler);
        vm.expectRevert(SourceEscrow.Expired.selector);
        escrow.claim(id, SECRET);
    }

    function test_G5_1_clientRefusesToRevealInsideTheMargin() public {
        Intent memory intent = _arrive();
        _lock(intent);
        _fill(intent);
        vm.warp(intent.timing.dstExpiry - REVEAL_MARGIN + 1);
        assertFalse(_clientMayReveal(intent, true));
    }

    /// Violating the reveal rule is unsafe: a secret published after the claim window lets the filler take the
    /// refund on QIE and redeem the depositor's funds on Base.
    function test_G5_1_revealAfterDstExpiry_Unsafe() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);

        vm.warp(intent.timing.dstExpiry + 1);
        _onQie();
        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.ClaimClosed.selector);
        executor.claim(intent, SECRET);

        executor.refund(IntentLib.id(intent));
        _fillerRedeems(id);
        assertEq(usdc.balanceOf(depositor), 100e6 - AMOUNT, "depositor paid");
        assertEq(qusdc.balanceOf(p.recipient), 0, "and received nothing");
    }

    // ---------------------------------------------------------------- G5.3: inclusion on QIE

    /// A claim starved of gas reverts with the secret public; a keeper that sees it settles before expiry.
    function test_G5_3_starvedClaim_keeperResubmits() public {
        Intent memory intent = _payName("bola.qie", p.recipient);
        bytes32 id = _lock(intent);
        _fill(intent);

        _onQie();
        uint256 required = executor.requiredClaimGas(intent);
        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.InsufficientGas.selector);
        executor.claim{gas: required}(intent, SECRET);

        vm.prank(makeAddr("keeper"));
        assertEq(uint8(executor.claim(intent, SECRET)), uint8(DestinationExecutor.Outcome.Executed));
        _fillerRedeems(id);
        assertEq(qusdc.balanceOf(p.recipient), intent.destination.amountOut);
    }

    /// If QIE halts or censors the claim past `dstExpiry` after the secret became visible, the depositor loses.
    /// This is the inclusion assumption of G5.3; the reveal margin bounds, but cannot remove, it.
    function test_G5_3_claimNeverIncludedBeforeExpiry_Unsafe() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);
        assertTrue(_clientMayReveal(intent, false));

        vm.warp(intent.timing.dstExpiry + 1);
        _onQie();
        executor.refund(IntentLib.id(intent));
        _fillerRedeems(id);
        assertEq(qusdc.balanceOf(p.recipient), 0);
        assertEq(usdc.balanceOf(p.fillerPayout), AMOUNT);
    }

    // ---------------------------------------------------------------- G5.4: secret confidentiality

    /// A secret that leaks before the fill lets anyone redeem the Base lock to the filler. If the filler then fills
    /// honestly, the depositor is still made whole...
    function test_G5_4_secretLeaksBeforeFill_honestFillerStillDelivers() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);

        _onBase();
        vm.prank(makeAddr("thief"));
        escrow.claim(id, SECRET);
        assertEq(usdc.balanceOf(p.fillerPayout), AMOUNT, "only the filler's payout can receive it");

        _fill(intent);
        _reveal(intent);
        assertEq(qusdc.balanceOf(p.recipient), intent.destination.amountOut);
    }

    /// ...but nothing forces the filler to fill once it has been paid.
    function test_G5_4_secretLeaksBeforeFill_Unsafe() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _onBase();
        vm.prank(makeAddr("thief"));
        escrow.claim(id, SECRET);

        vm.warp(intent.timing.srcExpiry);
        _onBase();
        vm.expectRevert(SourceEscrow.NotLocked.selector);
        escrow.refund(id);
        assertEq(usdc.balanceOf(depositor), 100e6 - AMOUNT);
    }

    // ---------------------------------------------------------------- reorgs and double spends

    /// A Base reorg that drops the lock after the filler filled is the filler's risk: the depositor still receives the
    /// destination value, and the filler has nothing to redeem until the authorization lands again.
    function test_sourceReorgAfterFill_isFillerRisk() public {
        Intent memory intent = _arrive();
        bytes32 id = IntentLib.id(intent);
        _fill(intent);
        assertTrue(_clientMayReveal(intent, false));
        _reveal(intent);
        assertEq(qusdc.balanceOf(p.recipient), intent.destination.amountOut);

        _onBase();
        vm.prank(p.filler);
        vm.expectRevert(SourceEscrow.NotLocked.selector);
        escrow.claim(id, SECRET);

        // The depositor's signed authorization is still valid until lockDeadline and anyone may resubmit it, so the
        // filler can re-land the lock and redeem with the now-public secret.
        _lock(intent);
        _fillerRedeems(id);
        assertEq(usdc.balanceOf(p.fillerPayout), AMOUNT);
    }

    function test_noDoubleSpendAcrossLegs() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);
        _reveal(intent);
        _fillerRedeems(id);

        _onBase();
        vm.prank(p.filler);
        vm.expectRevert(SourceEscrow.NotLocked.selector);
        escrow.claim(id, SECRET);
        vm.warp(intent.timing.srcExpiry);
        vm.expectRevert(SourceEscrow.NotLocked.selector);
        escrow.refund(id);
        _onQie();
        vm.expectRevert(DestinationExecutor.NotFilled.selector);
        executor.refund(IntentLib.id(intent));
    }

    /// The source always pays the filler named in the intent, whoever submits the redemption.
    function test_redemptionPaysOnlyTheIntentsFiller() public {
        Intent memory intent = _arrive();
        bytes32 id = _lock(intent);
        _fill(intent);
        _reveal(intent);

        _onBase();
        address otherFiller = makeAddr("otherFiller");
        vm.prank(otherFiller);
        escrow.claim(id, SECRET);
        assertEq(usdc.balanceOf(otherFiller), 0);
        assertEq(usdc.balanceOf(p.fillerPayout), AMOUNT);
    }
}
