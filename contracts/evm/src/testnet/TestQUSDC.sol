// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TestQUSDC
/// @notice TESTNET ONLY. QIE testnet has no official QUSDC, so Landfall's sandbox settles in this stand-in: a plain
/// 6-decimal ERC-20 like the real one (no hooks, pause or blocklist), which anyone can mint for testing.
contract TestQUSDC is ERC20 {
    uint256 public constant MAX_MINT = 1_000e6;

    error MintTooLarge();

    constructor() ERC20("Landfall Test QUSDC (testnet only)", "tQUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        if (amount > MAX_MINT) revert MintTooLarge();
        _mint(to, amount);
    }
}
