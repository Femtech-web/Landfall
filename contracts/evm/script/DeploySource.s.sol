// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";

import {IERC3009} from "../src/interfaces/IERC3009.sol";
import {SourceEscrow} from "../src/source/SourceEscrow.sol";

/// @notice Deploys SourceEscrow on a source chain and records it in deployments/<NETWORK>/<SOURCE_FILE>: source.json for
/// Base (the default), sources/<chain>.json for the others. Parameters come from the environment (scripts/deploy/deploy.sh).
contract DeploySource is Script {
    function run() external returns (SourceEscrow escrow) {
        address usdc = vm.envAddress("USDC");
        uint256 maxAmount = vm.envUint("MAX_AMOUNT");
        uint256 maxOpen = vm.envUint("MAX_OPEN");
        uint256 minClaimWindow = vm.envUint("MIN_CLAIM_WINDOW");
        uint256 minSettlementGap = vm.envUint("MIN_SETTLEMENT_GAP");
        uint256 maxLockDuration = vm.envUint("MAX_LOCK_DURATION");

        vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
        escrow = new SourceEscrow(IERC3009(usdc), maxAmount, maxOpen, minClaimWindow, minSettlementGap, maxLockDuration);
        vm.stopBroadcast();

        string memory o = "source";
        vm.serializeString(o, "network", vm.envString("NETWORK"));
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "sourceEscrow", address(escrow));
        vm.serializeAddress(o, "usdc", usdc);
        vm.serializeUint(o, "maxAmount", maxAmount);
        vm.serializeUint(o, "maxOpen", maxOpen);
        vm.serializeUint(o, "minClaimWindow", minClaimWindow);
        vm.serializeUint(o, "minSettlementGap", minSettlementGap);
        string memory json = vm.serializeUint(o, "maxLockDuration", maxLockDuration);
        vm.writeJson(json, string.concat("../../deployments/", vm.envString("NETWORK"), "/", vm.envOr("SOURCE_FILE", string("source.json"))));
    }
}
