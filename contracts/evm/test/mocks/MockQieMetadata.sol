// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IQieMetadata} from "../../src/interfaces/IQieMetadata.sol";

/// @notice Offline stand-in for a QIE ID metadata contract. Unset names return "" (free-ID contract behaviour) or
/// revert "Metadata:domain expired" (paid-ID contract behaviour), depending on `revertsWhenUnset`.
contract MockQieMetadata is IQieMetadata {
    bool public immutable revertsWhenUnset;
    mapping(bytes32 nameHash => string value) internal values;

    constructor(bool revertsWhenUnset_) {
        revertsWhenUnset = revertsWhenUnset_;
    }

    function set(string calldata name, address resolved) external {
        values[keccak256(bytes(name))] = resolved == address(0) ? "" : _lower(resolved);
    }

    function resolveMetadata(string calldata domain, string calldata) external view returns (string memory value) {
        value = values[keccak256(bytes(domain))];
        if (bytes(value).length == 0 && revertsWhenUnset) revert("Metadata:domain expired");
    }

    function _lower(address a) private pure returns (string memory) {
        bytes memory out = new bytes(42);
        bytes16 digits = "0123456789abcdef";
        out[0] = "0";
        out[1] = "x";
        uint160 v = uint160(a);
        for (uint256 i = 41; i > 1; --i) {
            out[i] = digits[v & 0xf];
            v >>= 4;
        }
        return string(out);
    }
}
