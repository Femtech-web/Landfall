// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {IQieMetadata, Sureword} from "../src/Sureword.sol";
import {MockQieMetadata, MockQUSDC} from "./Mocks.sol";

/// Drives random sequences of every action against two promisors and two beneficiaries.
contract Handler is Test {
    Sureword public immutable sureword;
    MockQUSDC public immutable token;
    uint256[2] public promisorKeys = [uint256(0xA11CE), uint256(0xB0B)];
    uint256[2] public beneficiaryKeys = [uint256(0xC4A), uint256(0xDA4)];
    bytes32[] public ids;
    uint256 salt;

    constructor(Sureword sureword_, MockQUSDC token_) {
        sureword = sureword_;
        token = token_;
        for (uint256 i; i < 2; i++) {
            address p = vm.addr(promisorKeys[i]);
            token.mint(p, 10_000e6);
            vm.prank(p);
            token.approve(address(sureword), type(uint256).max);
        }
    }

    function promisor(uint256 i) public view returns (address) {
        return vm.addr(promisorKeys[i % 2]);
    }

    function idCount() external view returns (uint256) {
        return ids.length;
    }

    function _sign(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function deposit(uint256 who, uint256 amount) external {
        amount = bound(amount, 1, 1_000e6);
        vm.prank(promisor(who));
        sureword.depositFor(promisor(who), amount);
    }

    function withdraw(uint256 who, uint256 amount) external {
        uint256 free = sureword.reserveOf(promisor(who));
        if (free == 0) return;
        vm.prank(promisor(who));
        sureword.withdraw(bound(amount, 1, free));
    }

    function open(uint256 who, uint256 to, uint256 amount, uint256 bps) external {
        Sureword.Commitment memory c = Sureword.Commitment({
            promisor: promisor(who),
            beneficiary: vm.addr(beneficiaryKeys[to % 2]),
            beneficiaryName: "",
            amount: bound(amount, 1, 2_000e6),
            backingBps: uint16(bound(bps, 0, 10_000)),
            deliverBy: uint64(block.timestamp + 3 days),
            rejectWindow: 1 days,
            payWindow: 1 days,
            termsHash: bytes32(salt),
            salt: ++salt
        });
        bytes32 id = sureword.commitmentId(c);
        try sureword.open(c, _sign(promisorKeys[who % 2], id), _sign(beneficiaryKeys[to % 2], id)) {
            ids.push(id);
        } catch {}
    }

    function _pick(uint256 seed) internal view returns (bytes32 id, Sureword.State memory s) {
        id = ids[seed % ids.length];
        (s.status, s.late, s.deliveredAt, s.deliverBy, s.rejectWindow, s.payWindow, s.promisor, s.beneficiary, s.amount, s.paid, s.backing, s.deliverableHash) =
            sureword.states(id);
    }

    function deliver(uint256 seed) external {
        if (ids.length == 0) return;
        (bytes32 id, Sureword.State memory s) = _pick(seed);
        vm.prank(s.beneficiary);
        try sureword.markDelivered(id, bytes32(seed)) {} catch {}
    }

    function reject(uint256 seed) external {
        if (ids.length == 0) return;
        (bytes32 id, Sureword.State memory s) = _pick(seed);
        vm.prank(s.promisor);
        try sureword.reject(id, bytes32(seed)) {} catch {}
    }

    function pay(uint256 seed, uint256 amount) external {
        if (ids.length == 0) return;
        (bytes32 id, Sureword.State memory s) = _pick(seed);
        vm.prank(s.promisor);
        try sureword.pay(id, bound(amount, 1, 3_000e6)) {} catch {}
    }

    function settle(uint256 seed) external {
        if (ids.length == 0) return;
        (bytes32 id,) = _pick(seed);
        try sureword.settle(id) {} catch {}
    }

    function lapse(uint256 seed) external {
        if (ids.length == 0) return;
        (bytes32 id,) = _pick(seed);
        try sureword.lapse(id) {} catch {}
    }

    function warp(uint256 seconds_) external {
        vm.warp(block.timestamp + bound(seconds_, 1, 2 days));
    }
}

contract SurewordInvariant is Test {
    Sureword sureword;
    MockQUSDC token;
    Handler handler;

    function setUp() public {
        vm.warp(1_800_000_000);
        token = new MockQUSDC();
        sureword = new Sureword(token, IQieMetadata(address(new MockQieMetadata(false))), IQieMetadata(address(new MockQieMetadata(true))), type(uint256).max);
        handler = new Handler(sureword, token);
        targetContract(address(handler));
    }

    /// The contract holds exactly the promisors' free reserves plus the backing allocated to open commitments.
    function invariant_balanceEqualsReservesPlusAllocations() public view {
        uint256 total;
        for (uint256 i; i < 2; i++) total += sureword.reserveOf(handler.promisor(i)) + sureword.allocatedOf(handler.promisor(i));
        assertEq(token.balanceOf(address(sureword)), total);
        assertEq(sureword.totalHeld(), total);
    }

    /// Allocated backing equals the backing still held by open and delivered commitments: nothing is pledged twice.
    function invariant_allocationsMatchLiveBacking() public view {
        uint256[2] memory live;
        for (uint256 k; k < handler.idCount(); k++) {
            (Sureword.Status status,,,,,,address promisor,,,, uint128 backing,) = sureword.states(handler.ids(k));
            if (status == Sureword.Status.Open || status == Sureword.Status.Delivered) {
                live[promisor == handler.promisor(0) ? 0 : 1] += backing;
            } else {
                assertEq(backing, 0);
            }
        }
        assertEq(sureword.allocatedOf(handler.promisor(0)), live[0]);
        assertEq(sureword.allocatedOf(handler.promisor(1)), live[1]);
    }
}
