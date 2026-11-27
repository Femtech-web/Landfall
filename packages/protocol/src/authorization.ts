import { type Address, type Hex, hashTypedData } from "viem";

import { type Intent, intentId } from "./intent.js";

/** The EIP-712 domain of a Circle FiatToken (native USDC). */
export interface UsdcDomain {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: Address;
}

export const RECEIVE_WITH_AUTHORIZATION_TYPES = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

/**
 * The one signature a depositor produces: a `ReceiveWithAuthorization` paying the source escrow, valid until the
 * intent's lock deadline, whose nonce is the intent id. Pass the result to a wallet's `signTypedData`.
 */
export function receiveAuthorization(intent: Intent, domain: UsdcDomain) {
  if (BigInt(domain.chainId) !== intent.route.srcChainId) {
    throw new Error("USDC domain chain does not match the intent's source chain");
  }
  if (domain.verifyingContract.toLowerCase() !== intent.source.token.toLowerCase()) {
    throw new Error("USDC domain contract does not match the intent's source token");
  }
  return {
    domain,
    types: RECEIVE_WITH_AUTHORIZATION_TYPES,
    primaryType: "ReceiveWithAuthorization",
    message: {
      from: intent.source.depositor,
      to: intent.route.srcEscrow,
      value: intent.source.amountIn,
      validAfter: intent.timing.validAfter,
      validBefore: intent.timing.lockDeadline,
      nonce: intentId(intent),
    },
  } as const;
}

/** The EIP-712 digest of the depositor's authorization (what an EOA signature recovers over). */
export function receiveAuthorizationDigest(intent: Intent, domain: UsdcDomain): Hex {
  return hashTypedData(receiveAuthorization(intent, domain));
}
