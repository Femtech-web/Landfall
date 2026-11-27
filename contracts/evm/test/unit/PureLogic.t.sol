// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {Intent, IntentLib, Timing} from "../../src/intent/Intent.sol";
import {Windows} from "../../src/intent/Windows.sol";

import {QieNamesHarness} from "../utils/QieNamesHarness.sol";

contract WindowsHarness {
    function check(Timing calldata t, uint256 minClaimWindow, uint256 minSettlementGap) external pure {
        Windows.check(t, minClaimWindow, minSettlementGap);
    }
}

/// @notice Offline properties of the pure building blocks every intent depends on.
contract PureLogicTest is Test {
    QieNamesHarness internal names;
    WindowsHarness internal windows;

    function setUp() public {
        names = new QieNamesHarness();
        windows = new WindowsHarness();
    }

    function testFuzz_parseAddress_roundTripsBothCases(address a) public view {
        vm.assume(a != address(0));
        string memory lower = vm.toLowercase(vm.toString(a));
        string memory upper = string.concat("0x", _upperHex(a));

        (bool ok, address parsed) = names.parseAddress(lower);
        assertTrue(ok);
        assertEq(parsed, a);
        (ok, parsed) = names.parseAddress(upper);
        assertTrue(ok);
        assertEq(parsed, a);
        (ok, parsed) = names.parseAddress(vm.toString(a));
        assertTrue(ok, "EIP-55 checksummed");
        assertEq(parsed, a);
    }

    function testFuzz_parseAddress_rejectsWrongLength(bytes calldata raw) public view {
        vm.assume(raw.length != 42);
        (bool ok,) = names.parseAddress(string(raw));
        assertFalse(ok);
    }

    function testFuzz_parseAddress_rejectsNonHexDigit(address a, uint8 position, uint8 junk) public view {
        vm.assume(a != address(0));
        bytes memory s = bytes(vm.toLowercase(vm.toString(a)));
        uint256 i = 2 + (uint256(position) % 40);
        bytes1 c = bytes1(junk);
        vm.assume(!((c >= "0" && c <= "9") || (c >= "a" && c <= "f") || (c >= "A" && c <= "F")));
        s[i] = c;
        (bool ok,) = names.parseAddress(string(s));
        assertFalse(ok);
    }

    /// Windows.check accepts exactly the orderings the protocol relies on.
    function testFuzz_windows_matchSpecification(
        uint32 validAfter,
        uint32 lockDeadline,
        uint32 fillDeadline,
        uint32 dstExpiry,
        uint32 srcExpiry,
        uint16 minClaimWindow,
        uint16 minSettlementGap
    ) public {
        Timing memory t = Timing(validAfter, lockDeadline, fillDeadline, dstExpiry, srcExpiry);
        bool valid = uint256(validAfter) < lockDeadline && lockDeadline <= fillDeadline
            && uint256(fillDeadline) + minClaimWindow <= dstExpiry && uint256(dstExpiry) + minSettlementGap <= srcExpiry;

        if (valid) {
            windows.check(t, minClaimWindow, minSettlementGap);
        } else {
            vm.expectRevert(Windows.BadWindows.selector);
            windows.check(t, minClaimWindow, minSettlementGap);
        }
    }

    /// The intent id changes with every field (spot-checked on the fields most likely to be tampered with).
    function testFuzz_intentId_isSensitiveToEveryCheckedField(uint256 delta) public pure {
        vm.assume(delta != 0);
        Intent memory base;
        base.version = IntentLib.VERSION;
        bytes32 id0 = IntentLib.id(base);

        Intent memory t = base;
        t.source.amountIn = delta;
        assertTrue(IntentLib.id(t) != id0);
        t = _copy(base);
        t.destination.amountOut = delta;
        assertTrue(IntentLib.id(t) != id0);
        t = _copy(base);
        t.timing.dstExpiry = delta;
        assertTrue(IntentLib.id(t) != id0);
        t = _copy(base);
        t.action.gasLimit = delta;
        assertTrue(IntentLib.id(t) != id0);
        t = _copy(base);
        t.salt = bytes32(delta);
        assertTrue(IntentLib.id(t) != id0);
    }

    function _copy(Intent memory i) internal pure returns (Intent memory) {
        return abi.decode(abi.encode(i), (Intent));
    }

    function _upperHex(address a) internal pure returns (string memory) {
        bytes memory out = new bytes(40);
        bytes16 digits = "0123456789ABCDEF";
        uint160 v = uint160(a);
        for (uint256 i = 40; i > 0; --i) {
            out[i - 1] = digits[v & 0xf];
            v >>= 4;
        }
        return string(out);
    }
}
