// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {IQieMetadata, Sureword} from "../src/Sureword.sol";

/// @notice Deploys Sureword on QIE and records it in ../deployments/<network>.json.
///   NETWORK=mainnet: QUSDC and QIE's own QIE ID metadata contracts.
///   NETWORK=testnet: the test QUSDC and test QIE ID registries that Landfall's sandbox publishes on QIE testnet.
contract DeploySureword is Script {
    function run() external returns (Sureword sureword) {
        string memory network = vm.envString("NETWORK");
        address token = vm.envAddress("QUSDC");
        address freeIds = vm.envAddress("QIE_FREE_IDS");
        address paidIds = vm.envAddress("QIE_PAID_IDS");
        uint256 maxHeld = vm.envUint("MAX_HELD");
        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        sureword = new Sureword(IERC20(token), IQieMetadata(freeIds), IQieMetadata(paidIds), maxHeld);
        vm.stopBroadcast();
        string memory o = "sureword";
        vm.serializeString(o, "network", network);
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "token", token);
        vm.serializeAddress(o, "freeIds", freeIds);
        vm.serializeAddress(o, "paidIds", paidIds);
        vm.serializeUint(o, "maxHeld", maxHeld);
        vm.serializeUint(o, "deployedAtBlock", block.number);
        string memory json = vm.serializeAddress(o, "sureword", address(sureword));
        vm.writeJson(json, string.concat("../deployments/", network, ".json"));
    }
}
