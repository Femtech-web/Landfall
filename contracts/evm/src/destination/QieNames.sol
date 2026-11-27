// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IQieMetadata} from "../interfaces/IQieMetadata.sol";

/// @notice On-chain QIE ID forward resolution, following QIE's own resolver order (qie-id-snap): query the
/// free-ID contract, then the paid-ID contract; a revert, an empty string or the zero address means "not here".
library QieNames {
    string internal constant EVM_KEY = "evm";
    /// Gas given to each lookup. Callers must have this available (twice, plus margin) before resolving, otherwise
    /// a caller could starve a lookup into its catch branch and make a resolvable name look unset.
    uint256 internal constant LOOKUP_GAS = 100_000;

    function resolve(IQieMetadata freeIds, IQieMetadata paidIds, string memory name)
        internal
        view
        returns (bool found, address resolved)
    {
        (found, resolved) = _lookup(freeIds, name);
        if (!found) (found, resolved) = _lookup(paidIds, name);
    }

    function _lookup(IQieMetadata metadata, string memory name) private view returns (bool, address) {
        try metadata.resolveMetadata{gas: LOOKUP_GAS}(name, EVM_KEY) returns (string memory value) {
            return parseAddress(value);
        } catch {
            return (false, address(0));
        }
    }

    /// @notice Parses a 0x-prefixed, 40-hex-digit string of either case. The zero address counts as unset.
    function parseAddress(string memory value) internal pure returns (bool ok, address parsed) {
        bytes memory s = bytes(value);
        if (s.length != 42 || s[0] != "0" || (s[1] != "x" && s[1] != "X")) return (false, address(0));
        uint160 acc;
        for (uint256 i = 2; i < 42; ++i) {
            (bool isHex, uint8 nibble) = _hexNibble(uint8(s[i]));
            if (!isHex) return (false, address(0));
            acc = (acc << 4) | nibble;
        }
        parsed = address(acc);
        ok = parsed != address(0);
    }

    function _hexNibble(uint8 c) private pure returns (bool, uint8) {
        if (c >= 0x30 && c <= 0x39) return (true, c - 0x30);
        if (c >= 0x61 && c <= 0x66) return (true, c - 0x57);
        if (c >= 0x41 && c <= 0x46) return (true, c - 0x37);
        return (false, 0);
    }
}
