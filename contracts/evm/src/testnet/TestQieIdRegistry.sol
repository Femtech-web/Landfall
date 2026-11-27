// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

import {IQieMetadata} from "../interfaces/IQieMetadata.sol";

/// @title TestQieIdRegistry
/// @notice TESTNET ONLY. QIE testnet has no QIE ID contracts, so the sandbox resolves test names through two of these,
/// mirroring mainnet's pair: the free-ID contract returns "" for an unknown name, the paid-ID contract reverts
/// "Metadata:domain expired" (`revertsWhenUnset`). Names are set by the owner.
contract TestQieIdRegistry is IQieMetadata, Ownable {
    bool public immutable revertsWhenUnset;
    mapping(bytes32 nameHash => string value) internal values;

    event NameSet(string name, address resolved);

    constructor(bool revertsWhenUnset_, address owner_) Ownable(owner_) {
        revertsWhenUnset = revertsWhenUnset_;
    }

    function set(string calldata name, address resolved) external onlyOwner {
        values[keccak256(bytes(name))] = resolved == address(0) ? "" : _lower(resolved);
        emit NameSet(name, resolved);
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
