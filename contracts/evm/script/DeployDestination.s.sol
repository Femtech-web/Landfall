// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Script} from "forge-std/Script.sol";

import {ImoleAdapter} from "../src/adapters/ImoleAdapter.sol";
import {DestinationExecutor} from "../src/destination/DestinationExecutor.sol";
import {IImolePAYG} from "../src/interfaces/IImolePAYG.sol";
import {IQieMetadata} from "../src/interfaces/IQieMetadata.sol";
import {TestMerchantAdapter, TestRejectingAdapter} from "../src/testnet/TestMerchantAdapter.sol";
import {TestQieIdRegistry} from "../src/testnet/TestQieIdRegistry.sol";
import {TestQUSDC} from "../src/testnet/TestQUSDC.sol";

/// @notice Deploys the QIE leg and records it in deployments/<NETWORK>/destination.json.
///   TESTNET=true   QIE testnet sandbox: TestQUSDC, two TestQieIdRegistry resolvers with sandbox names, a test merchant
///                  and a rejecting adapter (QIE testnet has no QUSDC, QIE ID or Imole).
///   TESTNET=false  QIE mainnet: the real QUSDC and QIE ID metadata contracts, and ImoleAdapter.
contract DeployDestination is Script {
    struct Deployed {
        address qusdc;
        address freeIds;
        address paidIds;
        address[] adapters;
        string[] adapterNames;
    }

    function run() external returns (DestinationExecutor executor) {
        uint256 key = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(key);
        bool testnet = vm.envBool("TESTNET");
        uint256 minClaimWindow = vm.envUint("MIN_CLAIM_WINDOW");
        uint256 minSettlementGap = vm.envUint("MIN_SETTLEMENT_GAP");

        vm.startBroadcast(key);
        Deployed memory d = testnet ? _sandbox(deployer) : _mainnet();
        executor = new DestinationExecutor(
            IERC20(d.qusdc),
            IQieMetadata(d.freeIds),
            IQieMetadata(d.paidIds),
            minClaimWindow,
            minSettlementGap,
            d.adapters
        );
        vm.stopBroadcast();

        string memory o = "destination";
        vm.serializeString(o, "network", vm.envString("NETWORK"));
        vm.serializeBool(o, "testnet", testnet);
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "destinationExecutor", address(executor));
        vm.serializeAddress(o, "qusdc", d.qusdc);
        vm.serializeAddress(o, "freeIds", d.freeIds);
        vm.serializeAddress(o, "paidIds", d.paidIds);
        vm.serializeAddress(o, "adapters", d.adapters);
        vm.serializeString(o, "adapterNames", d.adapterNames);
        vm.serializeUint(o, "minClaimWindow", minClaimWindow);
        string memory json = vm.serializeUint(o, "minSettlementGap", minSettlementGap);
        vm.writeJson(json, string.concat("../../deployments/", vm.envString("NETWORK"), "/destination.json"));
    }

    function _sandbox(address deployer) private returns (Deployed memory d) {
        TestQUSDC qusdc = new TestQUSDC();
        TestQieIdRegistry freeIds = new TestQieIdRegistry(false, deployer);
        TestQieIdRegistry paidIds = new TestQieIdRegistry(true, deployer);
        freeIds.set("bola.qie", vm.envAddress("SANDBOX_NAME_BOLA"));
        paidIds.set("ada.qie", vm.envAddress("SANDBOX_NAME_ADA"));

        d.qusdc = address(qusdc);
        d.freeIds = address(freeIds);
        d.paidIds = address(paidIds);
        d.adapters = new address[](2);
        d.adapters[0] = address(new TestMerchantAdapter(qusdc, vm.envAddress("SANDBOX_MERCHANT")));
        d.adapters[1] = address(new TestRejectingAdapter());
        d.adapterNames = new string[](2);
        d.adapterNames[0] = "TestMerchantAdapter";
        d.adapterNames[1] = "TestRejectingAdapter";
    }

    function _mainnet() private returns (Deployed memory d) {
        d.qusdc = 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5;
        d.freeIds = 0x8777d01d509D0eA71FB38F88F79867da558d5018;
        d.paidIds = 0xCFBcBCA93c607590b211c81C7DBcdbd7eD6CC6ED;
        d.adapters = new address[](1);
        d.adapters[0] = address(new ImoleAdapter(IImolePAYG(0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD)));
        d.adapterNames = new string[](1);
        d.adapterNames[0] = "ImoleAdapter";
    }
}
