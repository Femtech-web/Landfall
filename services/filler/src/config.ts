import { QIE, QIE_TESTNET, SOURCE_CHAINS, sourceChainById } from "@landfall/protocol";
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

export interface SourceConfig {
  chainId: number;
  rpcUrls: string[];
  escrow: Address;
  usdc: Address;
  confirmations: number;
  fromBlock: bigint;
}

export interface NetworkConfig {
  network: NetworkName;
  /**
   * "arrive" (the default): USDC on a source chain becomes QUSDC on QIE. "depart": QUSDC locked on QIE in a
   * DepartEscrow becomes USDC on another chain, through a DestinationExecutor deployed there.
   */
  direction?: "arrive" | "depart";
  /** The primary source chain (Base). */
  source: SourceConfig;
  /** Every source chain served, the primary first. Absent means the primary only. */
  sources?: SourceConfig[];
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

/**
 * Leaving QIE: the claim grant and the gas drop are ETH on Base, not QIE. The amounts follow the DepartEscrow's caps.
 * 0.00001 ETH covers a newcomer's first transactions on Base many times over.
 */
export const DEPART_POLICIES: Record<"testnet" | "mainnet", Policy> = {
  testnet: {
    ...POLICIES.testnet,
    gasDrop: 10_000_000_000_000n,
    minClaimantGas: 2_000_000_000_000n,
    maxClaimantGas: 200_000_000_000_000n,
  },
  mainnet: {
    ...POLICIES.mainnet,
    gasDrop: 10_000_000_000_000n,
    minClaimantGas: 2_000_000_000_000n,
    maxClaimantGas: 100_000_000_000_000n,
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

/** Every source chain this configuration serves, the primary first. */
export const sourcesOf = (config: NetworkConfig): SourceConfig[] => config.sources ?? [config.source];

export function sourceOf(config: NetworkConfig, chainId: number | bigint): SourceConfig | null {
  return sourcesOf(config).find((s) => s.chainId === Number(chainId)) ?? null;
}

/** The mainnet chain a source is priced at: itself, its mainnet for a testnet, Base for a local test chain. */
export function pricedChainId(chainId: number | bigint): number {
  const chain = sourceChainById(chainId);
  if (!chain) return SOURCE_CHAINS.base.chainId;
  return chain.mainnet ? SOURCE_CHAINS[chain.mainnet as keyof typeof SOURCE_CHAINS].chainId : chain.chainId;
}

/** Further source chains the market must price (Base's gas is always read). */
export const pricedSourceChains = (config: NetworkConfig): number[] =>
  [...new Set(sourcesOf(config).map((s) => pricedChainId(s.chainId)))].filter((id) => id !== SOURCE_CHAINS.base.chainId);

interface SourceDeployment {
  chainId: number;
  sourceEscrow: Address;
  usdc: Address;
}

export interface Deployments {
  source: SourceDeployment;
  /** Escrows on further source chains (deployments/<network>/sources/*.json). */
  sources?: SourceDeployment[];
  destination: { chainId: number; destinationExecutor: Address; qusdc: Address; adapters: Address[] };
}

/** The service's configuration from the recorded deployment (deployments/<network>/*.json) and the environment. */
export function networkConfig(network: "testnet" | "mainnet", deployments: Deployments, env: Env): NetworkConfig {
  const { source, destination } = deployments;
  const endpoints = rpc(network, env);
  const primary: SourceConfig = {
    chainId: source.chainId,
    rpcUrls: endpoints.source,
    escrow: source.sourceEscrow,
    usdc: source.usdc,
    confirmations: endpoints.confirmations,
    fromBlock: BigInt(env.SOURCE_FROM_BLOCK ?? 0),
  };
  // Further chains take their public endpoints and reorg margin from @landfall/protocol; RPC_URLS_<chainId> overrides.
  const extra = (deployments.sources ?? []).map((d): SourceConfig => {
    const chain = sourceChainById(d.chainId);
    if (!chain) throw new Error(`unknown source chain ${d.chainId}`);
    return {
      chainId: d.chainId,
      rpcUrls: list(env[`RPC_URLS_${d.chainId}`], chain.rpcUrls),
      escrow: d.sourceEscrow,
      usdc: d.usdc,
      confirmations: chain.confirmations,
      fromBlock: 0n,
    };
  });
  return {
    network,
    source: primary,
    sources: [primary, ...extra],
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

/**
 * The reverse route's configuration: QIE is the source (a DepartEscrow holding QUSDC), Base the destination (a
 * DestinationExecutor paying USDC), from deployments/<network>/depart/{source,destination}.json.
 */
export function departConfig(network: "testnet" | "mainnet", deployments: Deployments, env: Env): NetworkConfig {
  const testnet = network === "testnet";
  const base = testnet ? SOURCE_CHAINS.baseSepolia : SOURCE_CHAINS.base;
  const { source, destination } = deployments;
  const primary: SourceConfig = {
    chainId: source.chainId,
    rpcUrls: list(env.QIE_RPC_URLS, testnet ? QIE_TESTNET.rpcUrls : QIE.rpcUrls),
    escrow: source.sourceEscrow,
    usdc: source.usdc,
    confirmations: 1,
    fromBlock: 0n,
  };
  return {
    network,
    direction: "depart",
    source: primary,
    sources: [primary],
    destination: {
      chainId: destination.chainId,
      rpcUrls: list(env[`RPC_URLS_${destination.chainId}`], base.rpcUrls),
      executor: destination.destinationExecutor,
      qusdc: destination.qusdc,
      adapters: [],
      fromBlock: BigInt(env.DESTINATION_FROM_BLOCK ?? 0),
    },
    policy: DEPART_POLICIES[network],
  };
}
