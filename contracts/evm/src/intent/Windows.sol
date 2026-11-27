// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Timing} from "./Intent.sol";

/// @notice The ordering both chains enforce on an intent's deadlines:
///   validAfter < lockDeadline <= fillDeadline,
///   fillDeadline + minClaimWindow <= dstExpiry,
///   dstExpiry + minSettlementGap <= srcExpiry.
/// The claim window protects the depositor (time to verify the fill and reveal); the settlement gap protects
/// the filler (time to redeem the source after the secret becomes public on QIE).
library Windows {
    error BadWindows();

    function check(Timing calldata t, uint256 minClaimWindow, uint256 minSettlementGap) internal pure {
        if (
            t.validAfter >= t.lockDeadline || t.lockDeadline > t.fillDeadline
                || t.fillDeadline + minClaimWindow > t.dstExpiry || t.dstExpiry + minSettlementGap > t.srcExpiry
        ) revert BadWindows();
    }
}
