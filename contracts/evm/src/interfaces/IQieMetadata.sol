// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice QIE ID forward resolution. Two deployments exist on QIE mainnet: one for free (wallet) IDs and one
/// for paid IDs. The paid-ID contract reverts with "Metadata:domain expired" for names it does not hold.
interface IQieMetadata {
    function resolveMetadata(string calldata domain, string calldata key) external view returns (string memory);
}
