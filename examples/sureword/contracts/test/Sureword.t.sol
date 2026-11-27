// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

import {IQieMetadata, Sureword} from "../src/Sureword.sol";
import {MockQieMetadata, MockQUSDC} from "./Mocks.sol";

contract SurewordTest is Test {
    MockQUSDC token;
    MockQieMetadata freeIds;
    MockQieMetadata paidIds;
    Sureword sureword;

    uint256 constant CLIENT_KEY = 0xC11E;
    uint256 constant FREELANCER_KEY = 0xF8EE;
    address client;
    address freelancer;
    address stranger = address(0xBEEF);

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new MockQUSDC();
        freeIds = new MockQieMetadata(false);
        paidIds = new MockQieMetadata(true);
        sureword = new Sureword(token, IQieMetadata(address(freeIds)), IQieMetadata(address(paidIds)), 1_000e6);
        client = vm.addr(CLIENT_KEY);
        freelancer = vm.addr(FREELANCER_KEY);
        token.mint(client, 1_000e6);
        token.mint(stranger, 1_000e6);
        vm.prank(client);
        token.approve(address(sureword), type(uint256).max);
        vm.prank(stranger);
        token.approve(address(sureword), type(uint256).max);
        vm.prank(client);
        sureword.depositFor(client, 300e6);
    }

    // ------------------------------------------------------------------ helpers

    function commitment(uint256 amount, uint16 backingBps) internal view returns (Sureword.Commitment memory) {
        return Sureword.Commitment({
            promisor: client,
            beneficiary: freelancer,
            beneficiaryName: "",
            amount: amount,
            backingBps: backingBps,
            deliverBy: uint64(block.timestamp + 7 days),
            rejectWindow: 2 days,
            payWindow: 5 days,
            termsHash: keccak256("logo, 3 concepts, 2 rounds"),
            salt: 1
        });
    }

    function sign(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function openSigned(Sureword.Commitment memory c) internal returns (bytes32 id) {
        id = sureword.commitmentId(c);
        id = sureword.open(c, sign(CLIENT_KEY, id), sign(FREELANCER_KEY, id));
    }

    function deliver(bytes32 id) internal {
        vm.prank(freelancer);
        sureword.markDelivered(id, keccak256("final files"));
    }

    function status(bytes32 id) internal view returns (Sureword.Status s) {
        (s,,,,,,,,,,,) = sureword.states(id);
    }

    function record(address who) internal view returns (uint32 opened, uint32 kept, uint32 keptLate, uint32 rejected, uint32 missed) {
        (opened, kept, keptLate, rejected, missed,) = sureword.records(who);
    }

    // ------------------------------------------------------------------ opening

    function test_open_allocatesBackingExclusively() public {
        bytes32 id = openSigned(commitment(500e6, 4_000)); // 40% of 500 = 200 backed
        assertEq(uint8(status(id)), uint8(Sureword.Status.Open));
        assertEq(sureword.reserveOf(client), 100e6);
        assertEq(sureword.allocatedOf(client), 200e6);

        // The same reserve cannot back a second, incompatible obligation.
        Sureword.Commitment memory second = commitment(500e6, 4_000);
        second.salt = 2;
        bytes32 id2 = sureword.commitmentId(second);
        bytes memory a = sign(CLIENT_KEY, id2);
        bytes memory b = sign(FREELANCER_KEY, id2);
        vm.expectRevert(abi.encodeWithSelector(Sureword.InsufficientReserve.selector, 200e6, 100e6));
        sureword.open(second, a, b);
    }

    function test_allocatedBacking_cannotBeWithdrawn() public {
        openSigned(commitment(500e6, 4_000));
        vm.prank(client);
        vm.expectRevert(Sureword.Nothing.selector);
        sureword.withdraw(101e6);
        vm.prank(client);
        sureword.withdraw(100e6);
        assertEq(token.balanceOf(address(sureword)), 200e6);
    }

    function test_open_needsBothSignatures() public {
        Sureword.Commitment memory c = commitment(100e6, 3_000);
        bytes32 id = sureword.commitmentId(c);
        bytes memory clientSig = sign(CLIENT_KEY, id);
        vm.expectRevert(Sureword.BadSignature.selector);
        sureword.open(c, clientSig, sign(0xBAD, id));
        vm.expectRevert(Sureword.BadSignature.selector);
        sureword.open(c, sign(0xBAD, id), sign(FREELANCER_KEY, id));
    }

    function test_alteredTerms_invalidateSignatures() public {
        Sureword.Commitment memory c = commitment(100e6, 3_000);
        bytes32 id = sureword.commitmentId(c);
        bytes memory a = sign(CLIENT_KEY, id);
        bytes memory b = sign(FREELANCER_KEY, id);
        c.deliverBy += 30 days; // a later deadline is a different commitment
        vm.expectRevert(Sureword.BadSignature.selector);
        sureword.open(c, a, b);
        c = commitment(100e6, 3_000);
        c.amount = 50e6;
        vm.expectRevert(Sureword.BadSignature.selector);
        sureword.open(c, a, b);
    }

    function test_open_cannotBeReplayed() public {
        Sureword.Commitment memory c = commitment(100e6, 3_000);
        bytes32 id = sureword.commitmentId(c);
        bytes memory a = sign(CLIENT_KEY, id);
        bytes memory b = sign(FREELANCER_KEY, id);
        sureword.open(c, a, b);
        vm.expectRevert(Sureword.AlreadyUsed.selector);
        sureword.open(c, a, b);
    }

    function test_open_bindsTheBeneficiaryQieId() public {
        Sureword.Commitment memory c = commitment(100e6, 3_000);
        c.beneficiaryName = "ada.qie";
        freeIds.set("ada.qie", Strings.toHexString(freelancer));
        openSigned(c);

        c.salt = 2;
        freeIds.set("ada.qie", Strings.toHexString(stranger)); // the name now points elsewhere
        bytes32 id = sureword.commitmentId(c);
        bytes memory a = sign(CLIENT_KEY, id);
        bytes memory b = sign(FREELANCER_KEY, id);
        vm.expectRevert(abi.encodeWithSelector(Sureword.NameMismatch.selector, stranger));
        sureword.open(c, a, b);
    }

    function test_open_rejectsBadTerms() public {
        Sureword.Commitment memory c = commitment(100e6, 10_001);
        vm.expectRevert(Sureword.BadTerms.selector);
        sureword.open(c, "", "");
        c = commitment(100e6, 3_000);
        c.deliverBy = uint64(block.timestamp);
        vm.expectRevert(Sureword.BadTerms.selector);
        sureword.open(c, "", "");
    }

    // ------------------------------------------------------------------ outcomes

    function test_kept_paidInFull_releasesBacking() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        deliver(id);
        vm.prank(client);
        sureword.pay(id, 500e6);
        assertEq(uint8(status(id)), uint8(Sureword.Status.Kept));
        assertEq(token.balanceOf(freelancer), 500e6);
        assertEq(sureword.reserveOf(client), 300e6);
        assertEq(sureword.allocatedOf(client), 0);
        (, uint32 kept,,,) = record(client);
        assertEq(kept, 1);
    }

    function test_anyoneMayPay_forExampleALandfallAction() public {
        bytes32 id = openSigned(commitment(100e6, 3_000));
        vm.prank(stranger); // stands in for Landfall's executor or an adapter paying on the client's behalf
        sureword.pay(id, 150e6); // more than owed: only what is owed is taken
        assertEq(token.balanceOf(freelancer), 100e6);
        assertEq(token.balanceOf(stranger), 900e6);
        assertEq(uint8(status(id)), uint8(Sureword.Status.Kept)); // paid before delivery: kept early
    }

    function test_rejected_withinWindow_isPublicAndReleasesBacking() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        deliver(id);
        vm.warp(block.timestamp + 1 days);
        vm.prank(client);
        sureword.reject(id, keccak256("wrong format"));
        assertEq(uint8(status(id)), uint8(Sureword.Status.Rejected));
        assertEq(sureword.reserveOf(client), 300e6);
        (,,, uint32 rejected,) = record(client);
        assertEq(rejected, 1);
    }

    function test_reject_afterWindow_isDeemedAccepted() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        deliver(id);
        vm.warp(block.timestamp + 2 days + 1);
        vm.prank(client);
        vm.expectRevert(Sureword.TooLate.selector);
        sureword.reject(id, keccak256("too late"));
    }

    function test_onlyThePartiesActForThemselves() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        vm.prank(stranger);
        vm.expectRevert(Sureword.NotParty.selector);
        sureword.markDelivered(id, bytes32(0));
        deliver(id);
        vm.prank(freelancer);
        vm.expectRevert(Sureword.NotParty.selector);
        sureword.reject(id, bytes32(0));
    }

    function test_missed_settledByAnyone_backingToBeneficiary_thenCuredLate() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        deliver(id);
        vm.prank(stranger);
        vm.expectRevert(Sureword.TooEarly.selector);
        sureword.settle(id);

        vm.warp(sureword.dueAt(id) + 1);
        vm.prank(stranger); // permissionless: a keeper, the freelancer, anyone
        sureword.settle(id);
        assertEq(uint8(status(id)), uint8(Sureword.Status.Missed));
        assertEq(token.balanceOf(freelancer), 200e6);
        assertEq(sureword.allocatedOf(client), 0);
        assertEq(sureword.reserveOf(client), 100e6);
        (,,,, uint32 missed) = record(client);
        assertEq(missed, 1);

        vm.prank(client);
        sureword.pay(id, 1_000e6); // only the 300 still owed is taken
        assertEq(token.balanceOf(freelancer), 500e6);
        assertEq(uint8(status(id)), uint8(Sureword.Status.Kept));
        (, uint32 kept, uint32 keptLate,, uint32 missedAfter) = record(client);
        assertEq(kept, 0);
        assertEq(keptLate, 1);
        assertEq(missedAfter, 1); // the record keeps the miss
    }

    function test_fullyBacked_missIsMadeWhole_butStillRecorded() public {
        bytes32 id = openSigned(commitment(200e6, 10_000));
        deliver(id);
        vm.warp(sureword.dueAt(id) + 1);
        sureword.settle(id);
        assertEq(token.balanceOf(freelancer), 200e6);
        assertEq(uint8(status(id)), uint8(Sureword.Status.Kept));
        (,, uint32 keptLate,, uint32 missed) = record(client);
        assertEq(keptLate, 1);
        assertEq(missed, 1);
    }

    function test_settle_cannotFollowARejection_orAPayment() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        deliver(id);
        vm.prank(client);
        sureword.reject(id, keccak256("scope"));
        vm.warp(sureword.dueAt(id) + 1);
        vm.expectRevert(abi.encodeWithSelector(Sureword.WrongStatus.selector, Sureword.Status.Rejected));
        sureword.settle(id);
    }

    function test_lapsed_noDelivery_noRecordAgainstThePromisor() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        vm.expectRevert(Sureword.TooEarly.selector);
        sureword.lapse(id);
        vm.warp(block.timestamp + 7 days + 1);
        vm.prank(freelancer);
        vm.expectRevert(Sureword.TooLate.selector);
        sureword.markDelivered(id, bytes32(0));
        sureword.lapse(id);
        assertEq(uint8(status(id)), uint8(Sureword.Status.Lapsed));
        assertEq(sureword.reserveOf(client), 300e6);
        (, uint32 kept, uint32 keptLate, uint32 rejected, uint32 missed) = record(client);
        assertEq(kept + keptLate + rejected + missed, 0);
    }

    function test_cancel_needsBothParties() public {
        bytes32 id = openSigned(commitment(500e6, 4_000));
        bytes32 digest = sureword.cancelDigest(id);
        bytes memory clientSig = sign(CLIENT_KEY, digest);
        vm.expectRevert(Sureword.BadSignature.selector);
        sureword.cancel(id, clientSig, sign(0xBAD, digest));
        sureword.cancel(id, clientSig, sign(FREELANCER_KEY, digest));
        assertEq(uint8(status(id)), uint8(Sureword.Status.Cancelled));
        assertEq(sureword.reserveOf(client), 300e6);
    }

    /// The app signs commitments with viem; app/src/commitment.test.ts checks the same vector.
    function test_commitmentId_goldenVector() public {
        vm.chainId(1983);
        address at = 0x5a5A5a5a5A5a5a5a5a5A5a5A5A5a5a5A5A5A5A5A;
        deployCodeTo("Sureword.sol:Sureword", abi.encode(token, freeIds, paidIds, 1_000e6), at);
        Sureword.Commitment memory c = Sureword.Commitment({
            promisor: 0x1111111111111111111111111111111111111111,
            beneficiary: 0x2222222222222222222222222222222222222222,
            beneficiaryName: "ada.qie",
            amount: 25_000_000,
            backingBps: 5_000,
            deliverBy: 1_800_000_000,
            rejectWindow: 2 days,
            payWindow: 5 days,
            termsHash: keccak256("Logo: three concepts, two rounds of revisions."),
            salt: 42
        });
        assertEq(Sureword(at).commitmentId(c), GOLDEN_ID);
    }

    bytes32 constant GOLDEN_ID = 0x2aa1c8ff090c89283cefd4c9e8a2e9a2b92333211c175028a5245d44b04022ab;

    function test_holdings_areCappedAtDeployment() public {
        vm.prank(stranger);
        sureword.depositFor(client, 700e6);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Sureword.CapExceeded.selector, 0));
        sureword.depositFor(client, 1);

        vm.prank(client);
        sureword.withdraw(100e6);
        assertEq(sureword.totalHeld(), 900e6);
        vm.prank(stranger);
        sureword.depositFor(client, 100e6);
        assertEq(sureword.totalHeld(), sureword.maxHeld());
    }

    function test_resolve_freeThenPaid_andUnknownIsZero() public {
        paidIds.set("bola.qie", Strings.toHexString(freelancer));
        assertEq(sureword.resolve("bola.qie"), freelancer);
        assertEq(sureword.resolve("nobody.qie"), address(0));
    }
}
