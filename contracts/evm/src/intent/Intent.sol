// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Everything a depositor authorizes with a single EIP-3009 signature.
/// The intent's id is the 3009 nonce, so the signature binds every field: a relayer that changes any of them
/// produces a different nonce and the token rejects the authorization.
enum ActionKind {
    Arrive,
    Pay,
    Action
}

struct Route {
    uint256 srcChainId;
    address srcEscrow;
    uint256 dstChainId;
    address dstExecutor;
    address filler;
    address fillerPayout;
}

struct SourceLeg {
    address depositor;
    address token;
    uint256 amountIn;
    address refundTo;
    uint256 maxRefundTip;
}

struct DestinationLeg {
    address token;
    uint256 amountOut;
    uint256 gasDrop;
    address gasDropTo;
    uint256 claimantGas;
    address claimant;
    address fallbackRecipient;
}

/// Arrive: `recipient` receives the QUSDC.
/// Pay: `recipient` is the address `name` resolved to when the depositor signed; a different resolution at
///      settlement delivers to the fallback recipient instead.
/// Action: `adapter` runs with call data whose keccak256 is `dataHash`, under `gasLimit`.
struct Action {
    ActionKind kind;
    address recipient;
    string name;
    address adapter;
    bytes32 dataHash;
    uint256 gasLimit;
}

/// lockDeadline is the 3009 validBefore. dstExpiry is the last second a destination claim is valid;
/// srcExpiry is the first second a source refund is valid.
struct Timing {
    uint256 validAfter;
    uint256 lockDeadline;
    uint256 fillDeadline;
    uint256 dstExpiry;
    uint256 srcExpiry;
}

struct Intent {
    uint256 version;
    Route route;
    SourceLeg source;
    DestinationLeg destination;
    Action action;
    Timing timing;
    bytes32 hashlock;
    bytes32 salt;
}

library IntentLib {
    uint256 internal constant VERSION = 1;
    bytes32 internal constant DOMAIN = keccak256("Landfall.Intent");

    function id(Intent memory intent) internal pure returns (bytes32) {
        return keccak256(abi.encode(DOMAIN, intent));
    }

    function hashSecret(bytes32 secret) internal pure returns (bytes32) {
        return sha256(abi.encodePacked(secret));
    }
}
