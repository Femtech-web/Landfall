// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockQUSDC is ERC20 {
    constructor() ERC20("Mock QUSDC", "QUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// QIE's metadata contracts return "" or revert for names they do not hold.
contract MockQieMetadata {
    mapping(string => string) public records;
    bool public immutable revertsWhenUnset;

    constructor(bool revertsWhenUnset_) {
        revertsWhenUnset = revertsWhenUnset_;
    }

    function set(string calldata name, string calldata evmAddress) external {
        records[name] = evmAddress;
    }

    function resolveMetadata(string calldata name, string calldata) external view returns (string memory) {
        string memory value = records[name];
        if (bytes(value).length == 0 && revertsWhenUnset) revert("Metadata:domain expired");
        return value;
    }
}
