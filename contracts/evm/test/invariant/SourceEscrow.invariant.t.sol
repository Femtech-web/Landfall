// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SourceEscrow} from "../../src/source/SourceEscrow.sol";
import {IERC3009} from "../../src/interfaces/IERC3009.sol";
import {Intent} from "../../src/intent/Intent.sol";

import {IntentFixtures} from "../utils/IntentFixtures.sol";
import {MockUSDC} from "../mocks/MockUSDC.sol";

/// @notice Drives SourceEscrow through random locks, claims (right and wrong secrets), refunds (by depositors and
/// strangers) and time jumps, keeping ghost totals of every token movement.
contract SourceEscrowHandler is IntentFixtures {
    SourceEscrow public immutable escrow;
    MockUSDC public immutable usdc;

    uint256[] internal keys;
    Parties[] internal parties;
    bytes32[] public ids;
    mapping(bytes32 id => uint256) public depositorOf;
    mapping(bytes32 id => SourceEscrow.Status) public lastStatus;

    uint256 public ghostLocked;
    uint256 public ghostClaimed;
    uint256 public ghostRefunded;
    uint256 public ghostTips;
    bool public illegalTransition;

    constructor(SourceEscrow escrow_, MockUSDC usdc_) {
        escrow = escrow_;
        usdc = usdc_;
        for (uint256 i; i < 3; ++i) {
            (address a, uint256 k) = makeAddrAndKey(string.concat("depositor", vm.toString(i)));
            keys.push(k);
            parties.push(_parties(a));
        }
    }

    function idCount() external view returns (uint256) {
        return ids.length;
    }

    function lock(uint256 actorSeed, uint256 amount, uint256 saltSeed) external {
        uint256 i = actorSeed % keys.length;
        amount = bound(amount, 1, escrow.maxAmount());
        if (escrow.openAmount() + amount > escrow.maxOpen()) return;

        Intent memory intent =
            _intent(parties[i], address(escrow), address(usdc), address(1), address(2), amount, block.timestamp);
        intent.salt = keccak256(abi.encode(saltSeed, ids.length));
        usdc.mint(parties[i].depositor, amount);
        bytes32 id = escrow.lock(intent, _signIntent(keys[i], IERC3009(address(usdc)), intent));

        ids.push(id);
        depositorOf[id] = i;
        lastStatus[id] = SourceEscrow.Status.Locked;
        ghostLocked += amount;
    }

    function claim(uint256 idSeed, bool correctSecret) external {
        if (ids.length == 0) return;
        bytes32 id = ids[idSeed % ids.length];
        (, uint256 amount,,,,,) = escrow.locks(id);
        try escrow.claim(id, correctSecret ? SECRET : keccak256("wrong")) {
            ghostClaimed += amount;
        } catch {}
        _checkTransition(id);
    }

    function refund(uint256 idSeed, bool byStranger) external {
        if (ids.length == 0) return;
        bytes32 id = ids[idSeed % ids.length];
        (, uint256 amount,,, uint256 maxTip,,) = escrow.locks(id);
        address caller = byStranger ? makeAddr("stranger") : parties[depositorOf[id]].depositor;
        vm.prank(caller);
        try escrow.refund(id) {
            uint256 tip = byStranger ? (maxTip < amount ? maxTip : amount) : 0;
            ghostRefunded += amount - tip;
            ghostTips += tip;
        } catch {}
        _checkTransition(id);
    }

    function warp(uint256 seconds_) external {
        vm.warp(block.timestamp + bound(seconds_, 0, 1 hours));
    }

    function fillerPayout() external view returns (address) {
        return parties[0].fillerPayout;
    }

    function _checkTransition(bytes32 id) private {
        (SourceEscrow.Status now_,,,,,,) = escrow.locks(id);
        SourceEscrow.Status before = lastStatus[id];
        if (now_ != before && before != SourceEscrow.Status.Locked) illegalTransition = true;
        if (now_ == SourceEscrow.Status.None) illegalTransition = true;
        lastStatus[id] = now_;
    }
}

contract SourceEscrowInvariantTest is IntentFixtures {
    SourceEscrow internal escrow;
    MockUSDC internal usdc;
    SourceEscrowHandler internal handler;

    function setUp() public {
        vm.chainId(BASE_CHAIN_ID);
        usdc = new MockUSDC();
        escrow =
            new SourceEscrow(IERC3009(address(usdc)), 2e6, 50e6, MIN_CLAIM_WINDOW, MIN_SETTLEMENT_GAP, MAX_LOCK_DURATION);
        handler = new SourceEscrowHandler(escrow, usdc);
        targetContract(address(handler));
    }

    /// I1: the escrow holds exactly the open amount, which equals what was locked minus what left.
    function invariant_I1_conservation() public view {
        assertEq(usdc.balanceOf(address(escrow)), escrow.openAmount());
        assertEq(
            escrow.openAmount(),
            handler.ghostLocked() - handler.ghostClaimed() - handler.ghostRefunded() - handler.ghostTips()
        );
    }

    /// I1: the open amount is the sum over locks still in the Locked state.
    function invariant_I1_openAmountMatchesLocks() public view {
        uint256 open;
        for (uint256 i; i < handler.idCount(); ++i) {
            (SourceEscrow.Status status, uint256 amount,,,,,) = escrow.locks(handler.ids(i));
            if (status == SourceEscrow.Status.Locked) open += amount;
        }
        assertEq(open, escrow.openAmount());
    }

    /// I2: every lock moves None -> Locked -> {Claimed | Refunded} at most once.
    function invariant_I2_terminality() public view {
        assertFalse(handler.illegalTransition());
    }

    /// I3: redemptions only ever pay the filler payout named in the intents.
    function invariant_I3_claimsPayOnlyTheFiller() public view {
        assertEq(usdc.balanceOf(handler.fillerPayout()), handler.ghostClaimed());
    }

    /// I13 (source side): the open amount never exceeds the deployment cap.
    function invariant_capsHold() public view {
        assertLe(escrow.openAmount(), escrow.maxOpen());
    }
}
