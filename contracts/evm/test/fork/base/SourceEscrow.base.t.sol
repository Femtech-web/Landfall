// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SourceEscrow} from "../../../src/source/SourceEscrow.sol";
import {IERC3009} from "../../../src/interfaces/IERC3009.sol";
import {Intent, IntentLib} from "../../../src/intent/Intent.sol";
import {Windows} from "../../../src/intent/Windows.sol";

import {IntentFixtures} from "../../utils/IntentFixtures.sol";
import {MockSmartWallet} from "../../utils/MockSmartWallet.sol";

/// @notice B1: the source leg against Circle's real FiatToken v2.2 (native USDC on Base mainnet, forked).
/// Run: BASE_RPC_URL=... forge test --match-path 'test/fork/base/*'
contract SourceEscrowBaseForkTest is IntentFixtures {
    IERC3009 internal constant USDC = IERC3009(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);

    uint256 internal constant MAX_AMOUNT = 2e6;
    uint256 internal constant MAX_OPEN = 50e6;
    uint256 internal constant AMOUNT = 1e6;

    SourceEscrow internal escrow;
    uint256 internal depositorKey;
    address internal depositor;
    Parties internal p;

    function setUp() public {
        uint256 forkBlock = vm.envOr("BASE_FORK_BLOCK", uint256(0));
        string memory rpc = vm.envOr("BASE_RPC_URL", string("https://base-rpc.publicnode.com"));
        if (forkBlock == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, forkBlock);
        assertEq(block.chainid, BASE_CHAIN_ID, "not a Base fork");

        escrow = new SourceEscrow(USDC, MAX_AMOUNT, MAX_OPEN, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, MAX_LOCK_DURATION);
        (depositor, depositorKey) = makeAddrAndKey("depositor");
        p = _parties(depositor);
        deal(address(USDC), depositor, 10e6);
    }

    function _defaultIntent() internal view returns (Intent memory) {
        return _intent(
            p,
            address(escrow),
            address(USDC),
            makeAddrOffline("executor"),
            makeAddrOffline("qusdc"),
            AMOUNT,
            block.timestamp
        );
    }

    function makeAddrOffline(string memory name) internal pure returns (address) {
        return address(uint160(uint256(keccak256(bytes(name)))));
    }

    // ---------------------------------------------------------------- binding

    function test_lock_pullsExactlyTheSignedIntent() public {
        Intent memory intent = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, intent);
        bytes32 expectedId = IntentLib.id(intent);

        bytes32 id = escrow.lock(intent, sig);

        assertEq(id, expectedId, "id is the intent hash");
        assertTrue(USDC.authorizationState(depositor, id), "3009 nonce consumed is the intent id");
        assertEq(USDC.balanceOf(address(escrow)), AMOUNT);
        assertEq(USDC.balanceOf(depositor), 10e6 - AMOUNT);
        assertEq(escrow.openAmount(), AMOUNT);
        (SourceEscrow.Status status,,,,,,) = escrow.locks(id);
        assertEq(uint8(status), uint8(SourceEscrow.Status.Locked));
    }

    /// Every field a relayer could alter changes the nonce, so the signature no longer verifies.
    function test_lock_rejectsEveryTamperedField() public {
        Intent memory signed = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, signed);

        for (uint256 field; field < 12; ++field) {
            Intent memory t = _defaultIntent();
            if (field == 0) t.route.fillerPayout = makeAddr("attacker");
            if (field == 1) t.route.filler = makeAddr("attacker");
            if (field == 2) t.route.dstExecutor = makeAddr("attacker");
            if (field == 3) t.source.refundTo = makeAddr("attacker");
            if (field == 4) t.source.maxRefundTip = AMOUNT;
            if (field == 5) t.destination.amountOut = 1;
            if (field == 6) t.destination.fallbackRecipient = makeAddr("attacker");
            if (field == 7) t.action.recipient = makeAddr("attacker");
            if (field == 8) t.action.name = "attacker.qie";
            if (field == 9) t.hashlock = keccak256("attacker");
            if (field == 10) t.timing.srcExpiry += 1;
            if (field == 11) t.salt = keccak256("other");

            vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
            escrow.lock(t, sig);
        }
        assertEq(USDC.balanceOf(depositor), 10e6, "nothing moved");
    }

    // ---------------------------------------------------------------- front-running and replay

    /// The authorization is a ReceiveWithAuthorization, so it cannot be replayed as a TransferWithAuthorization.
    function test_frontRun_asTransferWithAuthorization_fails() public {
        Intent memory intent = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, intent);

        vm.prank(makeAddr("attacker"));
        vm.expectRevert();
        USDC.transferWithAuthorization(
            depositor, address(escrow), AMOUNT, 0, intent.timing.lockDeadline, IntentLib.id(intent), sig
        );
    }

    /// Only the payee (the escrow) may consume a ReceiveWithAuthorization, so the funds cannot reach the escrow
    /// without the escrow recording the lock.
    function test_frontRun_receiveWithAuthorizationDirectly_fails() public {
        Intent memory intent = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, intent);

        vm.prank(makeAddr("attacker"));
        vm.expectRevert(bytes("FiatTokenV2: caller must be the payee"));
        USDC.receiveWithAuthorization(
            depositor, address(escrow), AMOUNT, 0, intent.timing.lockDeadline, IntentLib.id(intent), sig
        );
    }

    function test_resubmission_isRejected() public {
        Intent memory intent = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, intent);
        escrow.lock(intent, sig);

        vm.expectRevert(SourceEscrow.AlreadyExists.selector);
        escrow.lock(intent, sig);
    }

    /// Anyone may submit the depositor's signed intent; the result is the same lock, so the relayer is not trusted.
    function test_anySubmitter_producesTheSameLock() public {
        Intent memory intent = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, intent);

        vm.prank(makeAddr("stranger"));
        bytes32 id = escrow.lock(intent, sig);
        (, uint256 amount, address payout, address refundTo,,,) = escrow.locks(id);
        assertEq(amount, AMOUNT);
        assertEq(payout, p.fillerPayout);
        assertEq(refundTo, depositor);
    }

    function test_lock_afterLockDeadline_fails() public {
        Intent memory intent = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, intent);
        vm.warp(intent.timing.lockDeadline);

        vm.expectRevert(bytes("FiatTokenV2: authorization is expired"));
        escrow.lock(intent, sig);
    }

    /// Before the relayer submits, the depositor can kill a signed intent with USDC's own cancelAuthorization.
    function test_depositor_canCancelBeforeSubmission() public {
        Intent memory intent = _defaultIntent();
        bytes memory sig = _signIntent(depositorKey, USDC, intent);
        bytes32 id = IntentLib.id(intent);

        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01", USDC.DOMAIN_SEPARATOR(), keccak256(abi.encode(CANCEL_AUTHORIZATION_TYPEHASH, depositor, id))
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(depositorKey, digest);
        (bool ok,) = address(USDC)
            .call(
                abi.encodeWithSignature(
                    "cancelAuthorization(address,bytes32,uint8,bytes32,bytes32)", depositor, id, v, r, s
                )
            );
        assertTrue(ok, "cancelAuthorization");

        vm.expectRevert(bytes("FiatTokenV2: authorization is used or canceled"));
        escrow.lock(intent, sig);
    }

    // ---------------------------------------------------------------- ERC-1271 depositors

    /// FiatToken v2.2's bytes-signature overload verifies ERC-1271 signatures, so smart-wallet depositors work.
    function test_lock_smartWalletDepositor() public {
        (address owner, uint256 ownerKey) = makeAddrAndKey("walletOwner");
        MockSmartWallet wallet = new MockSmartWallet(owner);
        deal(address(USDC), address(wallet), 5e6);

        Parties memory wp = _parties(address(wallet));
        Intent memory intent = _intent(
            wp,
            address(escrow),
            address(USDC),
            makeAddrOffline("executor"),
            makeAddrOffline("qusdc"),
            AMOUNT,
            block.timestamp
        );
        bytes memory sig = _signIntent(ownerKey, USDC, intent);

        bytes32 id = escrow.lock(intent, sig);
        assertTrue(USDC.authorizationState(address(wallet), id));
        assertEq(USDC.balanceOf(address(wallet)), 4e6);
    }

    function test_lock_smartWalletDepositor_wrongOwnerFails() public {
        (address owner,) = makeAddrAndKey("walletOwner");
        (, uint256 strangerKey) = makeAddrAndKey("stranger");
        MockSmartWallet wallet = new MockSmartWallet(owner);
        deal(address(USDC), address(wallet), 5e6);

        Parties memory wp = _parties(address(wallet));
        Intent memory intent = _intent(
            wp,
            address(escrow),
            address(USDC),
            makeAddrOffline("executor"),
            makeAddrOffline("qusdc"),
            AMOUNT,
            block.timestamp
        );

        bytes memory sig = _signIntent(strangerKey, USDC, intent);

        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        escrow.lock(intent, sig);
    }

    // ---------------------------------------------------------------- hash time-lock

    function test_claim_withSecret_paysFillerPayout() public {
        bytes32 id = _lockDefault();
        address keeper = makeAddr("anyone");

        vm.prank(keeper);
        escrow.claim(id, SECRET);

        assertEq(USDC.balanceOf(p.fillerPayout), AMOUNT);
        assertEq(USDC.balanceOf(address(escrow)), 0);
        assertEq(escrow.openAmount(), 0);
    }

    function test_claim_wrongSecret_fails() public {
        bytes32 id = _lockDefault();
        vm.expectRevert(SourceEscrow.BadSecret.selector);
        escrow.claim(id, keccak256("wrong"));
    }

    function test_claim_atExpiry_fails() public {
        Intent memory intent = _defaultIntent();
        bytes32 id = escrow.lock(intent, _signIntent(depositorKey, USDC, intent));
        vm.warp(intent.timing.srcExpiry);

        vm.expectRevert(SourceEscrow.Expired.selector);
        escrow.claim(id, SECRET);
    }

    function test_refund_beforeExpiry_fails() public {
        Intent memory intent = _defaultIntent();
        bytes32 id = escrow.lock(intent, _signIntent(depositorKey, USDC, intent));
        vm.warp(intent.timing.srcExpiry - 1);

        vm.expectRevert(SourceEscrow.NotExpired.selector);
        escrow.refund(id);
    }

    /// Recovery never depends on Landfall: any account can refund, earning at most the authorized tip.
    function test_refund_byStranger_paysCappedTip() public {
        Intent memory intent = _defaultIntent();
        bytes32 id = escrow.lock(intent, _signIntent(depositorKey, USDC, intent));
        vm.warp(intent.timing.srcExpiry);
        address stranger = makeAddr("stranger");

        vm.prank(stranger);
        escrow.refund(id);

        uint256 tip = intent.source.maxRefundTip;
        assertEq(USDC.balanceOf(stranger), tip);
        assertEq(USDC.balanceOf(depositor), 10e6 - tip);
        assertEq(USDC.balanceOf(address(escrow)), 0);
    }

    function test_refund_byDepositor_paysNoTip() public {
        Intent memory intent = _defaultIntent();
        bytes32 id = escrow.lock(intent, _signIntent(depositorKey, USDC, intent));
        vm.warp(intent.timing.srcExpiry);

        vm.prank(depositor);
        escrow.refund(id);
        assertEq(USDC.balanceOf(depositor), 10e6);
    }

    function test_terminalStates_areFinal() public {
        Intent memory intent = _defaultIntent();
        bytes32 id = escrow.lock(intent, _signIntent(depositorKey, USDC, intent));
        escrow.claim(id, SECRET);

        vm.expectRevert(SourceEscrow.NotLocked.selector);
        escrow.claim(id, SECRET);
        vm.warp(intent.timing.srcExpiry);
        vm.expectRevert(SourceEscrow.NotLocked.selector);
        escrow.refund(id);
    }

    // ---------------------------------------------------------------- validation and caps

    function test_lock_rejectsOverCap() public {
        Intent memory intent = _intent(
            p,
            address(escrow),
            address(USDC),
            makeAddrOffline("executor"),
            makeAddrOffline("qusdc"),
            MAX_AMOUNT + 1,
            block.timestamp
        );
        bytes memory sig = _signIntent(depositorKey, USDC, intent);
        vm.expectRevert(SourceEscrow.AmountOutOfRange.selector);
        escrow.lock(intent, sig);
    }

    function test_lock_rejectsBadWindows() public {
        Intent memory intent = _defaultIntent();
        intent.timing.srcExpiry = intent.timing.dstExpiry + MIN_SETTLEMENT_GAP - 1;
        bytes memory sig = _signIntent(depositorKey, USDC, intent);
        vm.expectRevert(Windows.BadWindows.selector);
        escrow.lock(intent, sig);
    }

    function test_lock_rejectsWrongChainOrEscrow() public {
        Intent memory intent = _defaultIntent();
        intent.route.srcChainId = 42_161;
        bytes memory sig = _signIntent(depositorKey, USDC, intent);
        vm.expectRevert(SourceEscrow.WrongChain.selector);
        escrow.lock(intent, sig);

        intent = _defaultIntent();
        intent.route.srcEscrow = makeAddr("otherEscrow");
        sig = _signIntent(depositorKey, USDC, intent);
        vm.expectRevert(SourceEscrow.WrongEscrow.selector);
        escrow.lock(intent, sig);
    }

    function _lockDefault() internal returns (bytes32) {
        Intent memory intent = _defaultIntent();
        return escrow.lock(intent, _signIntent(depositorKey, USDC, intent));
    }
}
