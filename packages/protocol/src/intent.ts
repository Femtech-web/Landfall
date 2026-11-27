import { type Address, type Hex, encodeAbiParameters, keccak256, stringToHex } from "viem";

/** Mirrors `ActionKind` in contracts/evm/src/intent/Intent.sol. */
export const ActionKind = {
  Arrive: 0,
  Pay: 1,
  Action: 2,
} as const;
export type ActionKind = (typeof ActionKind)[keyof typeof ActionKind];

export const INTENT_VERSION = 1n;

/** keccak256("Landfall.Intent"), the domain the contracts prepend before hashing an intent. */
export const INTENT_DOMAIN: Hex = keccak256(stringToHex("Landfall.Intent"));

export interface Route {
  srcChainId: bigint;
  srcEscrow: Address;
  dstChainId: bigint;
  dstExecutor: Address;
  filler: Address;
  fillerPayout: Address;
}

export interface SourceLeg {
  depositor: Address;
  token: Address;
  amountIn: bigint;
  refundTo: Address;
  maxRefundTip: bigint;
}

export interface DestinationLeg {
  token: Address;
  amountOut: bigint;
  gasDrop: bigint;
  gasDropTo: Address;
  claimantGas: bigint;
  claimant: Address;
  fallbackRecipient: Address;
}

export interface Action {
  kind: ActionKind;
  recipient: Address;
  name: string;
  adapter: Address;
  dataHash: Hex;
  gasLimit: bigint;
}

export interface Timing {
  validAfter: bigint;
  lockDeadline: bigint;
  fillDeadline: bigint;
  dstExpiry: bigint;
  srcExpiry: bigint;
}

export interface Intent {
  version: bigint;
  route: Route;
  source: SourceLeg;
  destination: DestinationLeg;
  action: Action;
  timing: Timing;
  hashlock: Hex;
  salt: Hex;
}

/** The `Intent` struct as an ABI tuple, field for field in declaration order. */
export const INTENT_ABI_PARAMETER = {
  type: "tuple",
  name: "intent",
  components: [
    { type: "uint256", name: "version" },
    {
      type: "tuple",
      name: "route",
      components: [
        { type: "uint256", name: "srcChainId" },
        { type: "address", name: "srcEscrow" },
        { type: "uint256", name: "dstChainId" },
        { type: "address", name: "dstExecutor" },
        { type: "address", name: "filler" },
        { type: "address", name: "fillerPayout" },
      ],
    },
    {
      type: "tuple",
      name: "source",
      components: [
        { type: "address", name: "depositor" },
        { type: "address", name: "token" },
        { type: "uint256", name: "amountIn" },
        { type: "address", name: "refundTo" },
        { type: "uint256", name: "maxRefundTip" },
      ],
    },
    {
      type: "tuple",
      name: "destination",
      components: [
        { type: "address", name: "token" },
        { type: "uint256", name: "amountOut" },
        { type: "uint256", name: "gasDrop" },
        { type: "address", name: "gasDropTo" },
        { type: "uint256", name: "claimantGas" },
        { type: "address", name: "claimant" },
        { type: "address", name: "fallbackRecipient" },
      ],
    },
    {
      type: "tuple",
      name: "action",
      components: [
        { type: "uint8", name: "kind" },
        { type: "address", name: "recipient" },
        { type: "string", name: "name" },
        { type: "address", name: "adapter" },
        { type: "bytes32", name: "dataHash" },
        { type: "uint256", name: "gasLimit" },
      ],
    },
    {
      type: "tuple",
      name: "timing",
      components: [
        { type: "uint256", name: "validAfter" },
        { type: "uint256", name: "lockDeadline" },
        { type: "uint256", name: "fillDeadline" },
        { type: "uint256", name: "dstExpiry" },
        { type: "uint256", name: "srcExpiry" },
      ],
    },
    { type: "bytes32", name: "hashlock" },
    { type: "bytes32", name: "salt" },
  ],
} as const;

/** `abi.encode(intent)`, as the contracts and the indexer see it. */
export function encodeIntent(intent: Intent): Hex {
  return encodeAbiParameters([INTENT_ABI_PARAMETER], [intent]);
}

/**
 * The intent id: `keccak256(abi.encode(INTENT_DOMAIN, intent))`. It is also the EIP-3009 nonce, so it is what the
 * depositor's signature binds.
 */
export function intentId(intent: Intent): Hex {
  return keccak256(encodeAbiParameters([{ type: "bytes32" }, INTENT_ABI_PARAMETER], [INTENT_DOMAIN, intent]));
}
