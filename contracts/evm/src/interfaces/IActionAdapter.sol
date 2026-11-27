// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice An adapter performs one application action with QUSDC pulled from the caller.
/// The executor approves exactly `amount`; whatever the adapter does not pull is delivered to the
/// intent's fallback recipient, so `execute` may spend less than `amount` but never more.
interface IActionAdapter {
    function execute(bytes32 intentId, uint256 amount, bytes calldata data) external;

    /// @return ok    whether `execute` would succeed now
    /// @return spend how much of `amount` it would pull
    function preview(uint256 amount, bytes calldata data) external view returns (bool ok, uint256 spend);
}
