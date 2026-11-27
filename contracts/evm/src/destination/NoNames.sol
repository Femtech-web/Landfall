// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IQieMetadata} from "../interfaces/IQieMetadata.sol";

/// @title NoNames
/// @notice A QIE ID registry with no names, for a DestinationExecutor deployed outside QIE (intents leaving QIE).
/// Every lookup finds nothing, so a Pay intent there delivers to its fallback; fillers only offer Arrive.
contract NoNames is IQieMetadata {
    function resolveMetadata(string calldata, string calldata) external pure returns (string memory) {
        return "";
    }
}
