// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {DestinationExecutor} from "../../../src/destination/DestinationExecutor.sol";
import {ImoleAdapter} from "../../../src/adapters/ImoleAdapter.sol";
import {IImolePAYG} from "../../../src/interfaces/IImolePAYG.sol";
import {IQieMetadata} from "../../../src/interfaces/IQieMetadata.sol";
import {ActionKind, Intent, IntentLib} from "../../../src/intent/Intent.sol";

import {IntentFixtures} from "../../utils/IntentFixtures.sol";
import {QieNamesHarness} from "../../utils/QieNamesHarness.sol";
import {
    DonatingAdapter,
    GasBurningAdapter,
    GreedyAdapter,
    ReentrantAdapter,
    ReturnBombAdapter,
    RevertingAdapter
} from "../../utils/HostileAdapters.sol";

interface IImoleTreasury {
    function treasury() external view returns (address);
}

/// @notice B4: the destination leg against QIE mainnet state (forked): real QUSDC, the real QIE ID metadata
/// contracts and a live Imole plan.
/// Run: QIE_RPC_URL=https://rpc1mainnet.qie.digital forge test --match-path 'test/fork/qie/*'
contract DestinationExecutorQieForkTest is IntentFixtures {
    IERC20 internal constant QUSDC = IERC20(0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5);
    IQieMetadata internal constant FREE_IDS = IQieMetadata(0x8777d01d509D0eA71FB38F88F79867da558d5018);
    IQieMetadata internal constant PAID_IDS = IQieMetadata(0xCFBcBCA93c607590b211c81C7DBcdbd7eD6CC6ED);
    IImolePAYG internal constant IMOLE = IImolePAYG(0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD);
    IImoleTreasury internal constant IMOLE_TREASURY = IImoleTreasury(0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD);
    address internal constant BASE_USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    string internal constant PAID_NAME = "anish.qie";
    address internal constant PAID_NAME_ADDRESS = 0xE63A7e2C9B068056916d02807A976d42d460C92f;
    string internal constant FREE_NAME = "wpugv8076.qie";
    address internal constant FREE_NAME_ADDRESS = 0x01FB22756f749A3c87ef145dBA983bE1bD0ABe99;
    string internal constant UNKNOWN_NAME = "landfall-nonexistent-name.qie";
    uint256 internal constant ACTIVE_PLAN = 1;
    uint256 internal constant MISSING_PLAN = 3;

    uint256 internal constant AMOUNT_IN = 1e6;

    DestinationExecutor internal executor;
    ImoleAdapter internal imoleAdapter;
    QieNamesHarness internal names;
    RevertingAdapter internal reverting;
    GasBurningAdapter internal gasBurning;
    ReturnBombAdapter internal returnBomb;
    GreedyAdapter internal greedy;
    DonatingAdapter internal donating;
    ReentrantAdapter internal reentrant;
    Parties internal p;

    function setUp() public {
        uint256 forkBlock = vm.envOr("QIE_FORK_BLOCK", uint256(0));
        string memory rpc = vm.envOr("QIE_RPC_URL", string("https://rpc1mainnet.qie.digital"));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        assertEq(block.chainid, QIE_CHAIN_ID, "not a QIE fork");

        imoleAdapter = new ImoleAdapter(IMOLE);
        reverting = new RevertingAdapter();
        gasBurning = new GasBurningAdapter();
        returnBomb = new ReturnBombAdapter();
        greedy = new GreedyAdapter(QUSDC);
        donating = new DonatingAdapter(QUSDC);
        reentrant = new ReentrantAdapter();
        names = new QieNamesHarness();

        address[] memory adapters = new address[](7);
        adapters[0] = address(imoleAdapter);
        adapters[1] = address(reverting);
        adapters[2] = address(gasBurning);
        adapters[3] = address(returnBomb);
        adapters[4] = address(greedy);
        adapters[5] = address(donating);
        adapters[6] = address(reentrant);
        executor = new DestinationExecutor(QUSDC, FREE_IDS, PAID_IDS, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, adapters);

        p = _parties(makeAddr("depositor"));
        deal(address(QUSDC), p.filler, 100e6);
        vm.deal(p.filler, 10 ether);
        vm.prank(p.filler);
        QUSDC.approve(address(executor), type(uint256).max);
    }

    // ---------------------------------------------------------------- builders

    function _arrive() internal view returns (Intent memory) {
        return
            _intent(
                p, makeAddrPure("srcEscrow"), BASE_USDC, address(executor), address(QUSDC), AMOUNT_IN, block.timestamp
            );
    }

    function _pay(string memory name, address expected) internal view returns (Intent memory intent) {
        intent = _arrive();
        intent.action.kind = ActionKind.Pay;
        intent.action.name = name;
        intent.action.recipient = expected;
    }

    function _action(address adapter, bytes memory data, uint256 gasLimit)
        internal
        view
        returns (Intent memory intent)
    {
        intent = _arrive();
        intent.action.kind = ActionKind.Action;
        intent.action.recipient = address(0);
        intent.action.adapter = adapter;
        intent.action.dataHash = keccak256(data);
        intent.action.gasLimit = gasLimit;
    }

    function _fill(Intent memory intent, bytes memory data) internal returns (bytes32) {
        uint256 value = intent.destination.claimantGas + intent.destination.gasDrop;
        vm.prank(p.filler);
        return executor.fill{value: value}(intent, data);
    }

    function _claim(Intent memory intent) internal returns (DestinationExecutor.Outcome) {
        vm.prank(p.claimant);
        return executor.claim(intent, SECRET);
    }

    function makeAddrPure(string memory name) internal pure returns (address) {
        return address(uint160(uint256(keccak256(bytes(name)))));
    }

    // ---------------------------------------------------------------- QIE ID resolution (real contracts)

    function test_names_resolvesPaidId() public view {
        (bool found, address resolved) = names.resolve(FREE_IDS, PAID_IDS, PAID_NAME);
        assertTrue(found);
        assertEq(resolved, PAID_NAME_ADDRESS);
    }

    function test_names_resolvesFreeId() public view {
        (bool found, address resolved) = names.resolve(FREE_IDS, PAID_IDS, FREE_NAME);
        assertTrue(found);
        assertEq(resolved, FREE_NAME_ADDRESS);
    }

    /// The free-ID contract returns "" and the paid-ID contract reverts "domain expired": both mean "not found".
    function test_names_unknownNameIsNotFound() public view {
        (bool found, address resolved) = names.resolve(FREE_IDS, PAID_IDS, UNKNOWN_NAME);
        assertFalse(found);
        assertEq(resolved, address(0));
    }

    function test_names_parseAddress() public view {
        (bool ok, address a) = names.parseAddress("0xe63a7e2c9b068056916d02807a976d42d460c92f");
        assertTrue(ok);
        assertEq(a, PAID_NAME_ADDRESS);
        (ok, a) = names.parseAddress("0xE63A7E2C9B068056916D02807A976D42D460C92F");
        assertTrue(ok);
        assertEq(a, PAID_NAME_ADDRESS);
        (ok,) = names.parseAddress("0x0000000000000000000000000000000000000000");
        assertFalse(ok, "zero address is unset");
        (ok,) = names.parseAddress("");
        assertFalse(ok);
        (ok,) = names.parseAddress("0xe63a7e2c9b068056916d02807a976d42d460c92");
        assertFalse(ok, "41 digits");
        (ok,) = names.parseAddress("0xg63a7e2c9b068056916d02807a976d42d460c92f");
        assertFalse(ok, "non-hex");
    }

    // ---------------------------------------------------------------- Arrive

    function test_arrive_fillFundsClaimantThenClaimDelivers() public {
        Intent memory intent = _arrive();
        bytes32 id = _fill(intent, "");

        assertEq(p.claimant.balance, intent.destination.claimantGas, "claim key funded at fill");
        assertEq(QUSDC.balanceOf(address(executor)), intent.destination.amountOut);

        vm.expectEmit(true, false, false, true, address(executor));
        emit DestinationExecutor.SecretRevealed(id, SECRET);
        DestinationExecutor.Outcome outcome = _claim(intent);

        assertEq(uint8(outcome), uint8(DestinationExecutor.Outcome.Executed));
        assertEq(QUSDC.balanceOf(p.recipient), intent.destination.amountOut);
        assertEq(p.fallbackRecipient.balance, intent.destination.gasDrop, "gas drop delivered");
        assertEq(QUSDC.balanceOf(address(executor)), 0);
    }

    // ---------------------------------------------------------------- Pay a QIE ID

    function test_pay_toBoundResolution_executes() public {
        Intent memory intent = _pay(PAID_NAME, PAID_NAME_ADDRESS);
        _fill(intent, "");
        uint256 before = QUSDC.balanceOf(PAID_NAME_ADDRESS);

        DestinationExecutor.Outcome outcome = _claim(intent);

        assertEq(uint8(outcome), uint8(DestinationExecutor.Outcome.Executed));
        assertEq(QUSDC.balanceOf(PAID_NAME_ADDRESS) - before, intent.destination.amountOut);
    }

    function test_pay_freeId_executes() public {
        Intent memory intent = _pay(FREE_NAME, FREE_NAME_ADDRESS);
        _fill(intent, "");
        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.Executed));
        assertEq(QUSDC.balanceOf(FREE_NAME_ADDRESS), intent.destination.amountOut);
    }

    /// The depositor bound the address the name resolved to when signing; anything else is never paid.
    function test_pay_resolutionDiffersFromBound_deliversToFallback() public {
        Intent memory intent = _pay(PAID_NAME, makeAddr("whatTheDepositorSaw"));
        _fill(intent, "");

        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.RecipientChanged));
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut);
    }

    /// The name's owner repoints it between fill and claim (simulated with a mocked resolver response).
    function test_pay_resolutionChangesAfterFill_deliversToFallback() public {
        Intent memory intent = _pay(PAID_NAME, PAID_NAME_ADDRESS);
        _fill(intent, "");
        address hijacker = makeAddr("hijacker");
        vm.mockCall(
            address(PAID_IDS),
            abi.encodeCall(IQieMetadata.resolveMetadata, (PAID_NAME, "evm")),
            abi.encode(vm.toString(hijacker))
        );
        (, address previewPayee,) = executor.preview(intent, "");
        assertEq(previewPayee, p.fallbackRecipient, "preview shows the change before reveal");

        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.RecipientChanged));
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut);
        assertEq(QUSDC.balanceOf(hijacker), 0, "the new resolution is never paid");
    }

    function test_pay_unknownName_deliversToFallback() public {
        Intent memory intent = _pay(UNKNOWN_NAME, makeAddr("anyone"));
        _fill(intent, "");
        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.NameNotResolved));
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut);
    }

    // ---------------------------------------------------------------- Imole (live plan)

    /// Pays a live Imole plan. 1 QUSDC covers more than the plan still owes: Imole is paid exactly the remainder
    /// (the plan becomes PaidOff and the kit NFT moves to the customer) and the rest reaches the fallback.
    function test_imole_paysLivePlanAndReturnsResidual() public {
        IImolePAYG.Plan memory planBefore = IMOLE.getPlan(ACTIVE_PLAN);
        assertEq(uint8(planBefore.status), uint8(IImolePAYG.Status.Active), "fork precondition: plan active");
        uint256 remaining = planBefore.terms.price - planBefore.totalPaid;
        address treasury = IMOLE_TREASURY.treasury();
        uint256 installerBefore = QUSDC.balanceOf(planBefore.installer);
        uint256 treasuryBefore = QUSDC.balanceOf(treasury);

        bytes memory data = abi.encode(ACTIVE_PLAN);
        Intent memory intent = _action(address(imoleAdapter), data, 400_000);
        _fill(intent, data);

        (DestinationExecutor.Outcome predicted,, uint256 spend) = executor.preview(intent, data);
        assertEq(uint8(predicted), uint8(DestinationExecutor.Outcome.Executed));
        assertEq(spend, remaining);

        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.Executed));

        IImolePAYG.Plan memory planAfter = IMOLE.getPlan(ACTIVE_PLAN);
        assertEq(planAfter.totalPaid, planBefore.terms.price, "plan fully paid");
        assertEq(uint8(planAfter.status), uint8(IImolePAYG.Status.PaidOff));
        // Imole splits each payment into its fee (to its treasury) and the installer's share. On this live plan the
        // treasury is the installer's own wallet, so measure both and count a shared wallet once.
        uint256 fee = (remaining * 100) / 10_000;
        if (treasury == planBefore.installer) {
            assertEq(QUSDC.balanceOf(treasury) - treasuryBefore, remaining, "installer and treasury paid");
        } else {
            assertEq(QUSDC.balanceOf(planBefore.installer) - installerBefore, remaining - fee, "installer paid");
            assertEq(QUSDC.balanceOf(treasury) - treasuryBefore, fee, "Imole fee paid");
        }
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut - remaining, "residual delivered");
        assertEq(QUSDC.balanceOf(address(executor)), 0);
        assertEq(QUSDC.allowance(address(executor), address(imoleAdapter)), 0, "allowance reset");
    }

    function test_imole_partialInstallment() public {
        IImolePAYG.Plan memory planBefore = IMOLE.getPlan(ACTIVE_PLAN);
        bytes memory data = abi.encode(ACTIVE_PLAN);
        Intent memory intent = _action(address(imoleAdapter), data, 400_000);
        intent.destination.amountOut = 100_000;
        _fill(intent, data);

        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.Executed));
        assertEq(IMOLE.getPlan(ACTIVE_PLAN).totalPaid, planBefore.totalPaid + 100_000);
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), 0, "nothing left over");
    }

    function test_imole_missingPlan_deliversToFallback() public {
        bytes memory data = abi.encode(MISSING_PLAN);
        Intent memory intent = _action(address(imoleAdapter), data, 400_000);
        _fill(intent, data);

        (DestinationExecutor.Outcome predicted,,) = executor.preview(intent, data);
        assertEq(uint8(predicted), uint8(DestinationExecutor.Outcome.ActionFailed), "preview warns before reveal");
        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.ActionFailed));
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut);
    }

    // ---------------------------------------------------------------- hostile adapters cannot block settlement

    function test_hostile_reverting() public {
        _assertFallsBack(address(reverting), 200_000);
    }

    function test_hostile_gasBurning() public {
        _assertFallsBack(address(gasBurning), 200_000);
    }

    function test_hostile_returnBomb() public {
        _assertFallsBack(address(returnBomb), 200_000);
    }

    function test_hostile_greedyTakesAtMostItsAllowance() public {
        Intent memory intent = _action(address(greedy), "", 200_000);
        _fill(intent, "");
        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.Executed));
        uint256 half = intent.destination.amountOut / 2;
        assertEq(QUSDC.balanceOf(address(greedy)), half);
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut - half);
        assertEq(QUSDC.balanceOf(address(executor)), 0);
    }

    function test_hostile_donatingCannotUnderflowSettlement() public {
        deal(address(QUSDC), address(donating), 5e6);
        Intent memory intent = _action(address(donating), "", 200_000);
        _fill(intent, "");
        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.Executed));
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut, "full amount still delivered");
    }

    /// An adapter cannot settle another intent from inside settlement (reentrancy guard), and the other intent
    /// stays claimable by its own depositor.
    function test_hostile_reentrancyIsContained() public {
        Intent memory victim = _arrive();
        victim.salt = keccak256("victim");
        _fill(victim, "");

        Intent memory intent = _action(address(reentrant), "", 300_000);
        reentrant.arm(victim, SECRET);
        _fill(intent, "");

        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.ActionFailed));
        (DestinationExecutor.Status victimStatus,,,,,) = executor.fills(IntentLib.id(victim));
        assertEq(uint8(victimStatus), uint8(DestinationExecutor.Status.Filled));
        assertEq(uint8(_claim(victim)), uint8(DestinationExecutor.Outcome.Executed));
    }

    function _assertFallsBack(address adapter, uint256 gasLimit) internal {
        Intent memory intent = _action(adapter, "", gasLimit);
        _fill(intent, "");
        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.ActionFailed));
        assertEq(QUSDC.balanceOf(p.fallbackRecipient), intent.destination.amountOut);
        assertEq(QUSDC.balanceOf(address(executor)), 0);
        assertEq(QUSDC.allowance(address(executor), adapter), 0);
    }

    // ---------------------------------------------------------------- gas starvation

    /// Starving a claim reverts it (the secret is then public and anyone resubmits); it never selects the fallback.
    function test_starvedPayClaim_revertsInsteadOfFallingBack() public {
        Intent memory intent = _pay(PAID_NAME, PAID_NAME_ADDRESS);
        _fill(intent, "");
        uint256 required = executor.requiredClaimGas(intent);

        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.InsufficientGas.selector);
        executor.claim{gas: required}(intent, SECRET);

        (DestinationExecutor.Status status,,,,,) = executor.fills(IntentLib.id(intent));
        assertEq(uint8(status), uint8(DestinationExecutor.Status.Filled), "still claimable");

        vm.prank(makeAddr("keeperWhoSawTheSecret"));
        assertEq(uint8(executor.claim(intent, SECRET)), uint8(DestinationExecutor.Outcome.Executed));
    }

    function test_starvedActionClaim_revertsInsteadOfFallingBack() public {
        bytes memory data = abi.encode(ACTIVE_PLAN);
        Intent memory intent = _action(address(imoleAdapter), data, 400_000);
        _fill(intent, data);
        uint256 required = executor.requiredClaimGas(intent);

        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.InsufficientGas.selector);
        executor.claim{gas: required}(intent, SECRET);

        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.Executed));
    }

    // ---------------------------------------------------------------- windows and refunds

    function test_claim_lastSecondValid_thenRefundOnly() public {
        Intent memory intent = _arrive();
        bytes32 id = _fill(intent, "");

        vm.warp(intent.timing.dstExpiry);
        vm.expectRevert(DestinationExecutor.NotExpired.selector);
        executor.refund(id);
        assertEq(uint8(_claim(intent)), uint8(DestinationExecutor.Outcome.Executed), "claim valid at dstExpiry");
    }

    function test_claim_afterExpiry_failsAndFillerRefunds() public {
        Intent memory intent = _arrive();
        bytes32 id = _fill(intent, "");
        uint256 fillerQusdc = QUSDC.balanceOf(p.filler);
        uint256 fillerNative = p.filler.balance;

        vm.warp(intent.timing.dstExpiry + 1);
        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.ClaimClosed.selector);
        executor.claim(intent, SECRET);

        vm.prank(makeAddr("anyone"));
        executor.refund(id);
        assertEq(QUSDC.balanceOf(p.filler) - fillerQusdc, intent.destination.amountOut);
        assertEq(p.filler.balance - fillerNative, intent.destination.gasDrop, "undelivered gas drop returned");

        vm.expectRevert(DestinationExecutor.NotFilled.selector);
        executor.refund(id);
        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.NotFilled.selector);
        executor.claim(intent, SECRET);
    }

    function test_refund_afterSettlement_fails() public {
        Intent memory intent = _arrive();
        bytes32 id = _fill(intent, "");
        _claim(intent);
        vm.warp(intent.timing.dstExpiry + 1);
        vm.expectRevert(DestinationExecutor.NotFilled.selector);
        executor.refund(id);
    }

    function test_claim_wrongSecretOrUnfilled_fails() public {
        Intent memory intent = _arrive();
        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.NotFilled.selector);
        executor.claim(intent, SECRET);

        _fill(intent, "");
        vm.prank(p.claimant);
        vm.expectRevert(DestinationExecutor.BadSecret.selector);
        executor.claim(intent, keccak256("wrong"));
    }

    // ---------------------------------------------------------------- fill validation

    function test_fill_onlyNamedFiller() public {
        Intent memory intent = _arrive();
        address impostor = makeAddr("impostor");
        deal(address(QUSDC), impostor, 10e6);
        vm.deal(impostor, 1 ether);
        vm.startPrank(impostor);
        QUSDC.approve(address(executor), type(uint256).max);
        vm.expectRevert(DestinationExecutor.NotFiller.selector);
        executor.fill{value: intent.destination.claimantGas + intent.destination.gasDrop}(intent, "");
        vm.stopPrank();
    }

    function test_fill_rejectsWrongValueLateAndDuplicate() public {
        Intent memory intent = _arrive();
        uint256 value = intent.destination.claimantGas + intent.destination.gasDrop;

        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.BadValue.selector);
        executor.fill{value: value - 1}(intent, "");

        _fill(intent, "");
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.AlreadyExists.selector);
        executor.fill{value: value}(intent, "");

        Intent memory late = _arrive();
        late.salt = keccak256("late");
        vm.warp(late.timing.fillDeadline + 1);
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.FillClosed.selector);
        executor.fill{value: value}(late, "");
    }

    function test_fill_rejectsWrongRouting() public {
        uint256 value;
        Intent memory intent = _arrive();
        value = intent.destination.claimantGas + intent.destination.gasDrop;

        intent.route.dstChainId = 8453;
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.WrongChain.selector);
        executor.fill{value: value}(intent, "");

        intent = _arrive();
        intent.route.dstExecutor = makeAddr("otherExecutor");
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.WrongExecutor.selector);
        executor.fill{value: value}(intent, "");

        intent = _arrive();
        intent.destination.token = makeAddr("otherToken");
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.WrongToken.selector);
        executor.fill{value: value}(intent, "");
    }

    function test_fill_rejectsMalformedActions() public {
        bytes memory data = abi.encode(ACTIVE_PLAN);
        Intent memory intent = _action(address(imoleAdapter), data, 400_000);
        uint256 value = intent.destination.claimantGas + intent.destination.gasDrop;

        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.BadAction.selector);
        executor.fill{value: value}(intent, abi.encode(MISSING_PLAN));

        intent = _action(makeAddr("notAllowlisted"), data, 400_000);
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.BadAction.selector);
        executor.fill{value: value}(intent, data);

        intent = _arrive();
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.BadAction.selector);
        executor.fill{value: value}(intent, data);

        intent = _pay("", makeAddr("anyone"));
        vm.prank(p.filler);
        vm.expectRevert(DestinationExecutor.BadAction.selector);
        executor.fill{value: value}(intent, "");
    }

    // ---------------------------------------------------------------- native gas drop to a contract that rejects it

    function test_gasDrop_toRejectingContract_isHeldAndWithdrawable() public {
        Intent memory intent = _arrive();
        intent.destination.gasDropTo = address(reverting);
        _fill(intent, "");
        _claim(intent);

        assertEq(executor.unsentNative(address(reverting)), intent.destination.gasDrop);
        assertEq(QUSDC.balanceOf(p.recipient), intent.destination.amountOut, "settlement unaffected");
    }

    // ---------------------------------------------------------------- conservation

    function test_conservation_acrossMixedOutcomes() public {
        Intent memory a = _arrive();
        a.salt = keccak256("a");
        Intent memory b = _pay(PAID_NAME, PAID_NAME_ADDRESS);
        b.salt = keccak256("b");
        Intent memory c = _action(address(reverting), "", 200_000);
        c.salt = keccak256("c");
        _fill(a, "");
        _fill(b, "");
        _fill(c, "");
        assertEq(QUSDC.balanceOf(address(executor)), a.destination.amountOut * 3);

        _claim(a);
        assertEq(QUSDC.balanceOf(address(executor)), a.destination.amountOut * 2);
        _claim(c);
        assertEq(QUSDC.balanceOf(address(executor)), a.destination.amountOut);

        vm.warp(b.timing.dstExpiry + 1);
        executor.refund(IntentLib.id(b));
        assertEq(QUSDC.balanceOf(address(executor)), 0);
        assertEq(address(executor).balance, 0, "no native left behind");
    }
}
