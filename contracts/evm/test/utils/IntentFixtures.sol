// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

import {IERC3009} from "../../src/interfaces/IERC3009.sol";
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

/// @notice Shared intent construction and EIP-3009 signing for every Landfall test suite.
abstract contract IntentFixtures is Test {
    bytes32 internal constant RECEIVE_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );
    bytes32 internal constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );
    bytes32 internal constant CANCEL_AUTHORIZATION_TYPEHASH =
        keccak256("CancelAuthorization(address authorizer,bytes32 nonce)");

    uint256 internal constant BASE_CHAIN_ID = 8453;
    uint256 internal constant QIE_CHAIN_ID = 1990;

    uint256 internal constant MIN_CLAIM_WINDOW = 10 minutes;
    uint256 internal constant MIN_SETTLEMENT_GAP = 3 hours;
    uint256 internal constant MAX_LOCK_DURATION = 2 days;

    bytes32 internal constant SECRET = keccak256("landfall-test-secret");

    struct Parties {
        address depositor;
        address filler;
        address fillerPayout;
        address refundTo;
        address claimant;
        address recipient;
        address fallbackRecipient;
    }

    function _parties(address depositor) internal returns (Parties memory p) {
        p.depositor = depositor;
        p.filler = makeAddr("filler");
        p.fillerPayout = makeAddr("fillerPayout");
        p.refundTo = depositor;
        p.claimant = makeAddr("ephemeralClaimant");
        p.recipient = makeAddr("recipient");
        p.fallbackRecipient = makeAddr("fallbackRecipient");
    }

    /// An Arrive intent with deadlines relative to `start`: lock within 10 min, fill within 15 min,
    /// claim until 40 min, source refundable from 3h40.
    function _intent(
        Parties memory p,
        address srcEscrow,
        address srcToken,
        address dstExecutor,
        address dstToken,
        uint256 amountIn,
        uint256 start
    ) internal pure returns (Intent memory intent) {
        intent.version = IntentLib.VERSION;
        intent.route = Route({
            srcChainId: BASE_CHAIN_ID,
            srcEscrow: srcEscrow,
            dstChainId: QIE_CHAIN_ID,
            dstExecutor: dstExecutor,
            filler: p.filler,
            fillerPayout: p.fillerPayout
        });
        intent.source = SourceLeg({
            depositor: p.depositor,
            token: srcToken,
            amountIn: amountIn,
            refundTo: p.refundTo,
            maxRefundTip: amountIn / 20
        });
        intent.destination = DestinationLeg({
            token: dstToken,
            amountOut: amountIn - amountIn / 200,
            gasDrop: 0.05 ether,
            gasDropTo: p.fallbackRecipient,
            claimantGas: 0.003 ether,
            claimant: p.claimant,
            fallbackRecipient: p.fallbackRecipient
        });
        intent.action = Action({
            kind: ActionKind.Arrive,
            recipient: p.recipient,
            name: "",
            adapter: address(0),
            dataHash: bytes32(0),
            gasLimit: 0
        });
        intent.timing = Timing({
            validAfter: 0,
            lockDeadline: start + 10 minutes,
            fillDeadline: start + 15 minutes,
            dstExpiry: start + 40 minutes,
            srcExpiry: start + 40 minutes + MIN_SETTLEMENT_GAP
        });
        intent.hashlock = IntentLib.hashSecret(SECRET);
        intent.salt = keccak256(abi.encode(p.depositor, start, amountIn));
    }

    function _authorizationDigest(
        IERC3009 token,
        bytes32 typehash,
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce
    ) internal view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(typehash, from, to, value, validAfter, validBefore, nonce));
        return keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash));
    }

    /// The single signature a Landfall depositor produces: ReceiveWithAuthorization to the escrow, nonce = intent id.
    function _signIntent(uint256 pk, IERC3009 token, Intent memory intent) internal view returns (bytes memory) {
        bytes32 digest = _authorizationDigest(
            token,
            RECEIVE_WITH_AUTHORIZATION_TYPEHASH,
            intent.source.depositor,
            intent.route.srcEscrow,
            intent.source.amountIn,
            intent.timing.validAfter,
            intent.timing.lockDeadline,
            IntentLib.id(intent)
        );
        return _sign(pk, digest);
    }

    function _sign(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }
}
