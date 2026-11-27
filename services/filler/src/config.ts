import { QIE, QIE_TESTNET, SOURCE_CHAINS } from "@landfall/protocol";
import type { Address, Hex } from "viem";

export type NetworkName = "testnet" | "mainnet" | "local";

/**
 * The filler's terms. The fee is priced from costs (src/pricing.ts): network gas at live mainnet prices, the gas
 * handed out, bulk rebalancing and a margin. Everything the filler pays on QIE is bounded here.
 */
export interface Policy {
  /** The margin: the larger of this share of the amount and `minMargin` (USDC, 6 decimals). */
  marginBps: bigint;
  minMargin: bigint;
  /**
   * The USDC (6 decimals) moved per rebalancing cycle (Base → Ethereum → QIE bridge → vault). Each intent pays its
   * share of one cycle's live gas cost. Stage 1 moves small batches, so the share is set honestly small.
   */
  rebalanceBatch: bigint;
  /** Network costs are quoted at this share (basis points) of the live estimate, for moves before the fill. */
  costSafetyBps: bigint;
  minAmount: bigint;
  maxAmount: bigint;
  /** QIE (wei) delivered to the depositor when they ask for gas; Arrive asks by default. */
  gasDrop: bigint;
  /** Bounds on the one-time claim key's grant, which is sized from the destination chain's live gas price. */
  minClaimantGas: bigint;
  maxClaimantGas: bigint;
  /** Bounds on the refund tip, which is sized from the refund's live gas cost (see pricing.ts). */
  minRefundTip: bigint;
  maxRefundTip: bigint;
  maxActionGas: bigint;
  /** Durations in seconds applied from the moment the depositor prepares (see the SDK's Quote). */
  windows: { lock: number; fill: number; claim: number; settlementGap: number };
  quoteTtl: number;
}

export interface NetworkConfig {
  network: NetworkName;
  source: { chainId: number; rpcUrls: string[]; escrow: Address; usdc: Address; confirmations: number; fromBlock: bigint };
  destination: { chainId: number; rpcUrls: string[]; executor: Address; qusdc: Address; adapters: Address[]; fromBlock: bigint };
  policy: Policy;
}

export interface Keys {
  filler: Hex;
  operator: Hex;
}

const PRICING = { marginBps: 10n, minMargin: 2_000n, rebalanceBatch: 25_000_000n, costSafetyBps: 15_000n } as const;

export const POLICIES: Record<"testnet" | "mainnet", Policy> = {
  // Short windows (the testnet escrow enforces minClaimWindow 2 min, minSettlementGap 10 min) so refunds finish fast.
  // Fees are priced exactly as on mainnet; only the claim grant follows QIE testnet's own gas price.
  testnet: {
    ...PRICING,
    minAmount: 100_000n,
    maxAmount: 50_000_000n,
    gasDrop: 10_000_000_000_000_000n,
    minClaimantGas: 100_000_000_000_000n,
    maxClaimantGas: 10_000_000_000_000_000n,
    minRefundTip: 2_000n,
    maxRefundTip: 50_000n,
    maxActionGas: 500_000n,
    windows: { lock: 300, fill: 300, claim: 600, settlementGap: 660 },
    quoteTtl: 120,
  },
  // Stage 1: matches the mainnet escrow's caps ($2 per intent) and windows (10 min lock, 25 min claim, 3 h settlement).
  mainnet: {
    ...PRICING,
    // 0.2 USDC: small enough for a public demo payment (Imole's demo kit invites about 1 QIE, ≈ $0.16).
    minAmount: 200_000n,
    maxAmount: 2_000_000n,
    gasDrop: 20_000_000_000_000_000n,
    minClaimantGas: 500_000_000_000_000n,
    maxClaimantGas: 5_000_000_000_000_000n,
    minRefundTip: 2_000n,
    maxRefundTip: 50_000n,
    maxActionGas: 500_000n,
    windows: { lock: 600, fill: 300, claim: 1_500, settlementGap: 10_800 },
    quoteTtl: 120,
  },
};

type Env = Record<string, string | undefined>;

const list = (value: string | undefined, fallback: readonly string[]) => (value ? value.split(",") : [...fallback]);

/** Public endpoints from @landfall/protocol; SOURCE_RPC_URLS and QIE_RPC_URLS (comma-separated) override them. */
function rpc(network: "testnet" | "mainnet", env: Env) {
  const testnet = network === "testnet";
  return {
    source: list(env.SOURCE_RPC_URLS, testnet ? SOURCE_CHAINS.baseSepolia.rpcUrls : SOURCE_CHAINS.base.rpcUrls),
    destination: list(env.QIE_RPC_URLS, testnet ? QIE_TESTNET.rpcUrls : QIE.rpcUrls),
    // Base makes a block every 200 ms: ten blocks is two seconds of reorg margin for the filler's own risk.
    confirmations: testnet ? 1 : 10,
  };
}

export interface Deployments {
  source: { chainId: number; sourceEscrow: Address; usdc: Address };
  destination: { chainId: number; destinationExecutor: Address; qusdc: Address; adapters: Address[] };
}

/** The service's configuration from the recorded deployment (deployments/<network>/*.json) and the environment. */
export function networkConfig(network: "testnet" | "mainnet", deployments: Deployments, env: Env): NetworkConfig {
  const { source, destination } = deployments;
  const endpoints = rpc(network, env);
  return {
    network,
    source: {
      chainId: source.chainId,
      rpcUrls: endpoints.source,
      escrow: source.sourceEscrow,
      usdc: source.usdc,
      confirmations: endpoints.confirmations,
      fromBlock: BigInt(env.SOURCE_FROM_BLOCK ?? 0),
    },
    destination: {
      chainId: destination.chainId,
      rpcUrls: endpoints.destination,
      executor: destination.destinationExecutor,
      qusdc: destination.qusdc,
      adapters: destination.adapters,
      fromBlock: BigInt(env.DESTINATION_FROM_BLOCK ?? 0),
    },
    policy: POLICIES[network],
  };
}
