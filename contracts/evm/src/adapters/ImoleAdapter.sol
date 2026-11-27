// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IActionAdapter} from "../interfaces/IActionAdapter.sol";
import {IImolePAYG} from "../interfaces/IImolePAYG.sol";

/// @title ImoleAdapter
/// @notice Pays toward an active Imole pay-as-you-go solar plan. Stateless and permissionless: it pulls only what
/// the plan still owes from its caller, so the executor's fallback receives the rest.
/// Call data: abi.encode(uint256 planId).
contract ImoleAdapter is IActionAdapter {
    using SafeERC20 for IERC20;

    IImolePAYG public immutable imole;
    IERC20 public immutable token;

    event PlanPaid(bytes32 indexed intentId, uint256 indexed planId, address indexed payer, uint256 amount);

    error NothingToPay();

    constructor(IImolePAYG imole_) {
        imole = imole_;
        token = IERC20(imole_.qusdc());
    }

    function execute(bytes32 intentId, uint256 amount, bytes calldata data) external {
        uint256 planId = abi.decode(data, (uint256));
        uint256 spend = _payable(planId, amount);
        if (spend == 0) revert NothingToPay();

        token.safeTransferFrom(msg.sender, address(this), spend);
        token.forceApprove(address(imole), spend);
        imole.pay(planId, spend);

        emit PlanPaid(intentId, planId, msg.sender, spend);
    }

    function preview(uint256 amount, bytes calldata data) external view returns (bool ok, uint256 spend) {
        spend = _payable(abi.decode(data, (uint256)), amount);
        ok = spend != 0;
    }

    function _payable(uint256 planId, uint256 amount) private view returns (uint256) {
        IImolePAYG.Plan memory plan = imole.getPlan(planId);
        if (plan.status != IImolePAYG.Status.Active) return 0;
        uint256 remaining = plan.terms.price - plan.totalPaid;
        return amount < remaining ? amount : remaining;
    }
}
