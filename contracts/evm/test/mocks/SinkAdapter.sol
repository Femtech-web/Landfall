// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IActionAdapter} from "../../src/interfaces/IActionAdapter.sol";

/// @notice A well-behaved adapter: pulls the full amount and forwards it to `sink`, as an application would.
contract SinkAdapter is IActionAdapter {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    address public immutable sink;

    constructor(IERC20 token_, address sink_) {
        token = token_;
        sink = sink_;
    }

    function execute(bytes32, uint256 amount, bytes calldata) external {
        token.safeTransferFrom(msg.sender, sink, amount);
    }

    function preview(uint256 amount, bytes calldata) external pure returns (bool, uint256) {
        return (true, amount);
    }
}
