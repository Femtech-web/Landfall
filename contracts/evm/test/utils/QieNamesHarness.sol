// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IQieMetadata} from "../../src/interfaces/IQieMetadata.sol";
import {QieNames} from "../../src/destination/QieNames.sol";

contract QieNamesHarness {
    function resolve(IQieMetadata freeIds, IQieMetadata paidIds, string calldata name)
        external
        view
        returns (bool, address)
    {
        return QieNames.resolve(freeIds, paidIds, name);
    }

    function parseAddress(string calldata value) external pure returns (bool, address) {
        return QieNames.parseAddress(value);
    }
}
