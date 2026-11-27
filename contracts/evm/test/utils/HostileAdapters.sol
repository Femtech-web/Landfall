// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {IActionAdapter} from "../../src/interfaces/IActionAdapter.sol";
import {DestinationExecutor} from "../../src/destination/DestinationExecutor.sol";
import {Intent} from "../../src/intent/Intent.sol";

/// Adapters that misbehave in specific ways. Each is allowlisted in tests to show that an allowlisted adapter still
/// cannot block settlement, take more than its allowance, or touch other intents' funds.

contract RevertingAdapter is IActionAdapter {
    function execute(bytes32, uint256, bytes calldata) external pure {
        revert("adapter says no");
    }

    function preview(uint256, bytes calldata) external pure returns (bool, uint256) {
        return (false, 0);
    }
}

contract GasBurningAdapter is IActionAdapter {
    function execute(bytes32, uint256, bytes calldata) external pure {
        while (true) {}
    }

    function preview(uint256 amount, bytes calldata) external pure returns (bool, uint256) {
        return (true, amount);
    }
}

contract ReturnBombAdapter is IActionAdapter {
    function execute(bytes32, uint256, bytes calldata) external pure {
        assembly {
            revert(0, 1000000)
        }
    }

    function preview(uint256 amount, bytes calldata) external pure returns (bool, uint256) {
        return (true, amount);
    }
}

/// Pulls only half, and also tries to pull more than the allowance.
contract GreedyAdapter is IActionAdapter {
    IERC20 public immutable token;

    constructor(IERC20 token_) {
        token = token_;
    }

    function execute(bytes32, uint256 amount, bytes calldata) external {
        // forge-lint: disable-next-line(erc20-unchecked-transfer)
        token.transferFrom(msg.sender, address(this), amount / 2);
        try token.transferFrom(msg.sender, address(this), amount) {} catch {}
    }

    function preview(uint256 amount, bytes calldata) external pure returns (bool, uint256) {
        return (true, amount / 2);
    }
}

/// Sends tokens back to the executor, which would underflow a naive balance-delta computation.
contract DonatingAdapter is IActionAdapter {
    IERC20 public immutable token;

    constructor(IERC20 token_) {
        token = token_;
    }

    function execute(bytes32, uint256, bytes calldata) external {
        // forge-lint: disable-next-line(erc20-unchecked-transfer)
        token.transfer(msg.sender, token.balanceOf(address(this)));
    }

    function preview(uint256, bytes calldata) external pure returns (bool, uint256) {
        return (true, 0);
    }
}

/// Tries to settle another intent from inside its own settlement.
contract ReentrantAdapter is IActionAdapter {
    bytes internal reentry;

    function arm(Intent calldata intent, bytes32 secret) external {
        reentry = abi.encodeCall(DestinationExecutor.claim, (intent, secret));
    }

    function execute(bytes32, uint256, bytes calldata) external {
        (bool ok, bytes memory reason) = msg.sender.call(reentry);
        if (!ok) {
            assembly {
                revert(add(reason, 0x20), mload(reason))
            }
        }
    }

    function preview(uint256 amount, bytes calldata) external pure returns (bool, uint256) {
        return (true, amount);
    }
}
