// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IActionAdapter} from "../interfaces/IActionAdapter.sol";

/// @title TestMerchantAdapter
/// @notice TESTNET ONLY. A stand-in application for the sandbox: pays an invoice reference to a merchant address, as
/// a real application adapter (such as ImoleAdapter on mainnet) would. Call data: abi.encode(bytes32 invoiceRef).
contract TestMerchantAdapter is IActionAdapter {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    address public immutable merchant;

    event InvoicePaid(bytes32 indexed intentId, bytes32 indexed invoiceRef, address indexed payer, uint256 amount);

    constructor(IERC20 token_, address merchant_) {
        token = token_;
        merchant = merchant_;
    }

    function execute(bytes32 intentId, uint256 amount, bytes calldata data) external {
        bytes32 invoiceRef = abi.decode(data, (bytes32));
        token.safeTransferFrom(msg.sender, merchant, amount);
        emit InvoicePaid(intentId, invoiceRef, msg.sender, amount);
    }

    function preview(uint256 amount, bytes calldata data) external pure returns (bool, uint256) {
        if (data.length != 32) return (false, 0);
        return (true, amount);
    }
}

/// @title TestRejectingAdapter
/// @notice TESTNET ONLY. An application that always refuses, so the sandbox can show "execute or deliver": the claim
/// still settles and the QUSDC reaches the depositor's fallback address.
contract TestRejectingAdapter is IActionAdapter {
    function execute(bytes32, uint256, bytes calldata) external pure {
        revert("TestRejectingAdapter: always refuses");
    }

    function preview(uint256, bytes calldata) external pure returns (bool, uint256) {
        return (false, 0);
    }
}
