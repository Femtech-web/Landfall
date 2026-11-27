// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {
    Action,
    ActionKind,
    DestinationLeg,
    Intent,
    IntentLib,
    Route,
    SourceLeg,
    Timing
} from "../../src/intent/Intent.sol";

/// @notice Cross-language vectors: the contracts are the source of truth for intent ids, hashlocks and the EIP-3009
/// digest a depositor signs; packages/protocol must reproduce every value byte for byte.
/// `forge test --match-contract GoldenVectors` verifies fixtures/golden/intents.json;
/// Integers are written as decimal strings so JavaScript consumers never lose precision.
/// `LANDFALL_WRITE_GOLDEN=1 forge test --match-contract GoldenVectors` regenerates it.
contract GoldenVectorsTest is Test {
    string internal constant PATH = "../../fixtures/golden/intents.json";

    bytes32 internal constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 internal constant RECEIVE_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );
    address internal constant BASE_USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    uint256 internal constant DEPOSITOR_KEY = 0xA11CE;
    bytes32 internal constant SECRET = 0x5ec2e75ec2e75ec2e75ec2e75ec2e75ec2e75ec2e75ec2e75ec2e75ec2e75ec2;

    function test_goldenVectors() public {
        Intent[3] memory intents = [_arrive(), _pay(), _action()];
        string[3] memory labels = ["arrive", "pay", "action"];

        string memory root = "root";
        string memory vectors;
        for (uint256 i; i < intents.length; ++i) {
            vectors = vm.serializeString(root, labels[i], _vector(labels[i], intents[i]));
        }
        vectors = vm.serializeBytes32(root, "domain", IntentLib.DOMAIN);
        vectors = vm.serializeBytes32(root, "usdcDomainSeparator", _usdcDomainSeparator());
        vectors = vm.serializeString(root, "secret", vm.toString(SECRET));
        vectors = vm.serializeBytes32(root, "hashlock", IntentLib.hashSecret(SECRET));

        if (vm.envOr("LANDFALL_WRITE_GOLDEN", false)) {
            vm.writeJson(vectors, PATH);
            return;
        }
        string memory committed = vm.readFile(PATH);
        for (uint256 i; i < intents.length; ++i) {
            string memory key = string.concat(".", labels[i], ".id");
            assertEq(vm.parseJsonBytes32(committed, key), IntentLib.id(intents[i]), labels[i]);
        }
        assertEq(vm.parseJsonBytes32(committed, ".hashlock"), IntentLib.hashSecret(SECRET));
    }

    function _vector(string memory label, Intent memory intent) internal returns (string memory) {
        bytes32 id = IntentLib.id(intent);
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                _usdcDomainSeparator(),
                keccak256(
                    abi.encode(
                        RECEIVE_WITH_AUTHORIZATION_TYPEHASH,
                        intent.source.depositor,
                        intent.route.srcEscrow,
                        intent.source.amountIn,
                        intent.timing.validAfter,
                        intent.timing.lockDeadline,
                        id
                    )
                )
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(DEPOSITOR_KEY, digest);

        string memory obj = label;
        vm.serializeBytes(obj, "encodedIntent", abi.encode(intent));
        vm.serializeBytes32(obj, "id", id);
        vm.serializeBytes32(obj, "authorizationDigest", digest);
        vm.serializeBytes(obj, "signature", abi.encodePacked(r, s, v));
        return vm.serializeString(obj, "intent", _intentJson(label, intent));
    }

    function _intentJson(string memory label, Intent memory i) internal returns (string memory) {
        string memory o = string.concat(label, ".intent");
        vm.serializeString(o, "version", vm.toString(i.version));
        vm.serializeString(o, "route", _routeJson(o, i.route));
        vm.serializeString(o, "source", _sourceJson(o, i.source));
        vm.serializeString(o, "destination", _destinationJson(o, i.destination));
        vm.serializeString(o, "action", _actionJson(o, i.action));
        vm.serializeString(o, "timing", _timingJson(o, i.timing));
        vm.serializeBytes32(o, "hashlock", i.hashlock);
        return vm.serializeBytes32(o, "salt", i.salt);
    }

    function _routeJson(string memory parent, Route memory r) internal returns (string memory) {
        string memory o = string.concat(parent, ".route");
        vm.serializeString(o, "srcChainId", vm.toString(r.srcChainId));
        vm.serializeAddress(o, "srcEscrow", r.srcEscrow);
        vm.serializeString(o, "dstChainId", vm.toString(r.dstChainId));
        vm.serializeAddress(o, "dstExecutor", r.dstExecutor);
        vm.serializeAddress(o, "filler", r.filler);
        return vm.serializeAddress(o, "fillerPayout", r.fillerPayout);
    }

    function _sourceJson(string memory parent, SourceLeg memory s) internal returns (string memory) {
        string memory o = string.concat(parent, ".source");
        vm.serializeAddress(o, "depositor", s.depositor);
        vm.serializeAddress(o, "token", s.token);
        vm.serializeString(o, "amountIn", vm.toString(s.amountIn));
        vm.serializeAddress(o, "refundTo", s.refundTo);
        return vm.serializeString(o, "maxRefundTip", vm.toString(s.maxRefundTip));
    }

    function _destinationJson(string memory parent, DestinationLeg memory d) internal returns (string memory) {
        string memory o = string.concat(parent, ".destination");
        vm.serializeAddress(o, "token", d.token);
        vm.serializeString(o, "amountOut", vm.toString(d.amountOut));
        vm.serializeString(o, "gasDrop", vm.toString(d.gasDrop));
        vm.serializeAddress(o, "gasDropTo", d.gasDropTo);
        vm.serializeString(o, "claimantGas", vm.toString(d.claimantGas));
        vm.serializeAddress(o, "claimant", d.claimant);
        return vm.serializeAddress(o, "fallbackRecipient", d.fallbackRecipient);
    }

    function _actionJson(string memory parent, Action memory a) internal returns (string memory) {
        string memory o = string.concat(parent, ".action");
        vm.serializeString(o, "kind", vm.toString(uint256(a.kind)));
        vm.serializeAddress(o, "recipient", a.recipient);
        vm.serializeString(o, "name", a.name);
        vm.serializeAddress(o, "adapter", a.adapter);
        vm.serializeBytes32(o, "dataHash", a.dataHash);
        return vm.serializeString(o, "gasLimit", vm.toString(a.gasLimit));
    }

    function _timingJson(string memory parent, Timing memory t) internal returns (string memory) {
        string memory o = string.concat(parent, ".timing");
        vm.serializeString(o, "validAfter", vm.toString(t.validAfter));
        vm.serializeString(o, "lockDeadline", vm.toString(t.lockDeadline));
        vm.serializeString(o, "fillDeadline", vm.toString(t.fillDeadline));
        vm.serializeString(o, "dstExpiry", vm.toString(t.dstExpiry));
        return vm.serializeString(o, "srcExpiry", vm.toString(t.srcExpiry));
    }

    function _usdcDomainSeparator() internal pure returns (bytes32) {
        return
            keccak256(
                abi.encode(EIP712_DOMAIN_TYPEHASH, keccak256("USD Coin"), keccak256("2"), uint256(8453), BASE_USDC)
            );
    }

    // ---------------------------------------------------------------- canonical intents

    function _base() internal pure returns (Intent memory i) {
        i.version = IntentLib.VERSION;
        i.route = Route({
            srcChainId: 8453,
            srcEscrow: address(uint160(0x005000000000000000000000000000000000000001)),
            dstChainId: 1990,
            dstExecutor: address(uint160(0x00d000000000000000000000000000000000000001)),
            filler: address(uint160(0x00f000000000000000000000000000000000000001)),
            fillerPayout: address(uint160(0x00f000000000000000000000000000000000000002))
        });
        i.source = SourceLeg({
            depositor: vm.addr(DEPOSITOR_KEY),
            token: BASE_USDC,
            amountIn: 1_500_000,
            refundTo: vm.addr(DEPOSITOR_KEY),
            maxRefundTip: 50_000
        });
        i.destination = DestinationLeg({
            token: 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5,
            amountOut: 1_492_500,
            gasDrop: 0.05 ether,
            gasDropTo: address(uint160(0x00fa11bac000000000000000000000000000000001)),
            claimantGas: 0.003 ether,
            claimant: address(uint160(0x00c1a1000000000000000000000000000000000001)),
            fallbackRecipient: address(uint160(0x00fa11bac000000000000000000000000000000001))
        });
        i.timing = Timing({
            validAfter: 0,
            lockDeadline: 1_800_000_600,
            fillDeadline: 1_800_000_900,
            dstExpiry: 1_800_002_400,
            srcExpiry: 1_800_013_200
        });
        i.hashlock = IntentLib.hashSecret(SECRET);
        i.salt = keccak256("landfall-golden");
    }

    function _arrive() internal pure returns (Intent memory i) {
        i = _base();
        i.action = Action({
            kind: ActionKind.Arrive,
            recipient: address(uint160(0x00fa11bac000000000000000000000000000000001)),
            name: "",
            adapter: address(0),
            dataHash: bytes32(0),
            gasLimit: 0
        });
    }

    function _pay() internal pure returns (Intent memory i) {
        i = _base();
        i.action = Action({
            kind: ActionKind.Pay,
            recipient: 0xE63A7e2C9B068056916d02807A976d42d460C92f,
            name: "anish.qie",
            adapter: address(0),
            dataHash: bytes32(0),
            gasLimit: 0
        });
    }

    function _action() internal pure returns (Intent memory i) {
        i = _base();
        i.action = Action({
            kind: ActionKind.Action,
            recipient: address(0),
            name: "",
            adapter: address(uint160(0x00ada9000000000000000000000000000000000001)),
            dataHash: keccak256(abi.encode(uint256(1))),
            gasLimit: 400_000
        });
    }
}
