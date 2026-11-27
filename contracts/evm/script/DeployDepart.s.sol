// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {DepartEscrow} from "../src/source/DepartEscrow.sol";
import {DestinationExecutor} from "../src/destination/DestinationExecutor.sol";
import {NoNames} from "../src/destination/NoNames.sol";
import {IQieMetadata} from "../src/interfaces/IQieMetadata.sol";

/// @notice Deploys one leg of the reverse route (QUSDC on QIE out to USDC elsewhere) and records it in
/// deployments/<NETWORK>/depart/<LEG>.json. Parameters come from the environment (scripts/deploy/deploy-depart.sh).
///   LEG=source       on QIE: a DepartEscrow over QUSDC
///   LEG=destination  on the destination chain: NoNames and a DestinationExecutor over its USDC, with no adapters
contract DeployDepart is Script {
    function run() external {
        string memory leg = vm.envString("LEG");
        address token = vm.envAddress("TOKEN");
        uint256 minClaimWindow = vm.envUint("MIN_CLAIM_WINDOW");
        uint256 minSettlementGap = vm.envUint("MIN_SETTLEMENT_GAP");
        string memory o = "depart";
        vm.serializeString(o, "network", vm.envString("NETWORK"));
        vm.serializeUint(o, "chainId", block.chainid);
        string memory json;

        if (keccak256(bytes(leg)) == keccak256("source")) {
            uint256 maxAmount = vm.envUint("MAX_AMOUNT");
            uint256 maxOpen = vm.envUint("MAX_OPEN");
            uint256 maxLockDuration = vm.envUint("MAX_LOCK_DURATION");
            vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
            DepartEscrow escrow = new DepartEscrow(IERC20(token), maxAmount, maxOpen, minClaimWindow, minSettlementGap, maxLockDuration);
            vm.stopBroadcast();
            vm.serializeAddress(o, "usdc", token);
            vm.serializeUint(o, "maxAmount", maxAmount);
            vm.serializeUint(o, "maxOpen", maxOpen);
            json = vm.serializeAddress(o, "sourceEscrow", address(escrow));
        } else {
            vm.startBroadcast(vm.envUint("DEPLOYER_KEY"));
            NoNames none = new NoNames();
            DestinationExecutor executor = new DestinationExecutor(
                IERC20(token), IQieMetadata(address(none)), IQieMetadata(address(none)), minClaimWindow, minSettlementGap, new address[](0)
            );
            vm.stopBroadcast();
            vm.serializeAddress(o, "qusdc", token);
            vm.serializeAddress(o, "noNames", address(none));
            json = vm.serializeAddress(o, "destinationExecutor", address(executor));
        }
        vm.writeJson(json, string.concat("../../deployments/", vm.envString("NETWORK"), "/depart/", leg, ".json"));
    }
}
