// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The subset of Imole's pay-as-you-go solar contract (QIE mainnet
/// 0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD) that Landfall uses. `pay` accepts payment from any address
/// and caps `amount` at the plan's remaining balance.
interface IImolePAYG {
    enum Status {
        None,
        Pending,
        Active,
        PaidOff,
        Repossessed,
        Cancelled
    }

    struct Terms {
        uint128 price;
        uint128 deposit;
        uint128 installment;
        uint32 period;
        uint32 grace;
        uint32 repossessAfter;
        bool requireKyc;
    }

    struct Plan {
        uint256 kitId;
        address installer;
        address customer;
        Terms terms;
        uint64 startedAt;
        uint64 paidUntil;
        uint128 totalPaid;
        Status status;
    }

    function pay(uint256 planId, uint256 amount) external;

    function getPlan(uint256 planId) external view returns (Plan memory);

    function qusdc() external view returns (address);
}
