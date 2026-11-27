import type { QuoteCosts } from "@landfall/sdk";

import type { Policy } from "./config.js";
import type { Market, SourceGas } from "./market.js";

/** Gas used per transaction, measured on the live testnet deployment (docs/results/testnet), rounded up. */
export const GAS_UNITS = {
  lock: 275_000n,
  redeem: 90_000n,
  fill: 210_000n,
  fillAction: 260_000n,
  /** DestinationExecutor.SETTLE_RESERVE, and QieNames.LOOKUP_GAS for each of the two lookups a Pay makes. */
  settle: 150_000n,
  lookup: 100_000n,
  /** What the SDK adds on top of requiredClaimGas for the claim's own intrinsic cost and checks. */
  claimOverhead: 250_000n,
  /** SourceEscrow.refund. */
  refund: 70_000n,
};

/** Base's chain id: the primary source, whose gas the market reports in its own fields. */
const BASE = 8453;
const ETHEREUM = 1;

/** A source chain's gas, by mainnet chain id. An unpriced chain fails closed: no quote rather than a guess. */
export function sourceGasOf(market: Market, chainId: number = BASE): SourceGas {
  if (chainId === BASE) return { gasPrice: market.baseGasPrice, l1Fee: market.baseL1Fee };
  const gas = market.sources?.[chainId];
  if (!gas) throw new Error(`no gas price for source chain ${chainId}`);
  return gas;
}

/** The refund tip pays a third party three times the refund's own gas: enough to bother, never a profit on a failure. */
const REFUND_TIP_MULTIPLE = 3n;

/**
 * One rebalancing cycle, which moves repaid USDC from a source chain back to QUSDC on QIE:
 * - Source chain (not Ethereum): approve and burn through CCTP.
 * - Ethereum: receive the CCTP mint, approve, then lock on QIE's EthereumBridge. USDC repaid on Ethereum itself skips
 *   the burn and the mint.
 * - QIE: approve WUSDC, then depositAndMint into the QUSD vault.
 */
export const REBALANCE_UNITS = { burn: 160_000n, ethereum: 330_000n, ethereumDirect: 200_000n, qie: 220_000n };

/** What one rebalancing cycle from `srcChainId` costs in gas (USDC base units), at the market's prices. */
export function rebalanceCycleCost(market: Market, srcChainId: number = BASE): bigint {
  const qie = usdcFor(REBALANCE_UNITS.qie * market.qieGasPrice, market.qieUsd);
  if (srcChainId === ETHEREUM) return usdcFor(REBALANCE_UNITS.ethereumDirect * market.ethereumGasPrice, market.ethUsd) + qie;
  const source = sourceGasOf(market, srcChainId);
  return (
    usdcFor(REBALANCE_UNITS.burn * source.gasPrice + source.l1Fee.redeem, market.ethUsd) +
    usdcFor(REBALANCE_UNITS.ethereum * market.ethereumGasPrice, market.ethUsd) +
    qie
  );
}

export interface PriceInput {
  kind: "arrive" | "pay" | "action";
  amountIn: bigint;
  actionGas: bigint;
  gasDrop: boolean;
  /** The source chain, as its mainnet chain id (testnets are priced at their mainnet's conditions). Default: Base. */
  srcChainId?: number;
  /** "depart": QUSDC on QIE out to USDC on Base, the reverse route. Default: "arrive". */
  direction?: "arrive" | "depart";
}

export interface Priced {
  costs: QuoteCosts;
  fee: bigint;
  /** QIE (wei) the filler sends with the fill: the gas drop, and the claim key's grant on the destination chain. */
  gasDrop: bigint;
  claimantGas: bigint;
  /** The network part of the fee, which moves with gas and token prices between quote and submission. */
  networkCosts: bigint;
  /**
   * The most a third party may keep for refunding an expired lock to its depositor (maxRefundTip). It is sized from the
   * refund's gas, not the amount, because it comes out of the depositor's refund, even when the filler failed to fill.
   */
  refundTip: bigint;
}

/** USDC base units (6 decimals) for `wei` of a token priced at `usd`, rounded up. */
export function usdcFor(wei: bigint, usd: number): bigint {
  const priceE8 = BigInt(Math.ceil(usd * 1e8));
  return (wei * priceE8 + 10n ** 20n - 1n) / 10n ** 20n;
}

const bps = (amount: bigint, points: bigint) => (amount * points + 9_999n) / 10_000n;

/** Gas the depositor's claim may need: what requiredClaimGas reserves for this kind, plus the claim's own overhead. */
export function claimUnits(kind: PriceInput["kind"], actionGas: bigint): bigint {
  const forward = kind === "pay" ? (2n * GAS_UNITS.lookup * 64n) / 63n : kind === "action" ? (actionGas * 64n) / 63n : 0n;
  return GAS_UNITS.settle + forward + GAS_UNITS.claimOverhead;
}

/**
 * Price an intent from its costs. The fee covers source-chain gas (lock and redemption, with any L1 data fee), QIE gas
 * (fill), the claim key's gas grant, the optional gas drop, its share of a rebalancing cycle and the filler's margin. Network costs are
 * quoted at `costSafetyBps` of the live estimate. The claim grant actually sent is sized from the destination chain's
 * live gas price (`destinationGasPrice`), which on testnet differs from the mainnet price the fee is computed at.
 */
export function price(policy: Policy, market: Market, destinationGasPrice: bigint, input: PriceInput): Priced {
  if (input.direction === "depart") return priceDeparture(policy, market, destinationGasPrice, input);
  const safety = (usdc: bigint) => bps(usdc, policy.costSafetyBps);
  const units = claimUnits(input.kind, input.actionGas);
  const source = sourceGasOf(market, input.srcChainId);
  const sourceGas = safety(usdcFor((GAS_UNITS.lock + GAS_UNITS.redeem) * source.gasPrice + source.l1Fee.lock + source.l1Fee.redeem, market.ethUsd));
  const fillUnits = input.kind === "action" ? GAS_UNITS.fillAction : GAS_UNITS.fill;
  const destinationGas = safety(usdcFor(fillUnits * market.qieGasPrice, market.qieUsd));
  // The grant covers the claim at twice the gas price it was quoted at; what is unused stays with the depositor's key.
  const atLeast = (wei: bigint) => (wei > policy.minClaimantGas ? wei : policy.minClaimantGas);
  const claimGas = usdcFor(atLeast(units * market.qieGasPrice * 2n), market.qieUsd);
  const gasDrop = input.gasDrop ? policy.gasDrop : 0n;
  const costs: QuoteCosts = {
    sourceGas,
    destinationGas,
    claimGas,
    gasDrop: usdcFor(gasDrop, market.qieUsd),
    // This intent's share of a cycle: the cycle's cost, spread over the batch the filler moves at a time.
    rebalancing: (safety(rebalanceCycleCost(market, input.srcChainId)) * input.amountIn + policy.rebalanceBatch - 1n) / policy.rebalanceBatch,
    margin: (() => {
      const proportional = bps(input.amountIn, policy.marginBps);
      return proportional > policy.minMargin ? proportional : policy.minMargin;
    })(),
  };
  return {
    costs,
    fee: costs.sourceGas + costs.destinationGas + costs.claimGas + costs.gasDrop + costs.rebalancing + costs.margin,
    gasDrop,
    claimantGas: atLeast(units * destinationGasPrice * 2n),
    networkCosts: sourceGas + destinationGas + claimGas,
    refundTip: (() => {
      const tip = usdcFor(GAS_UNITS.refund * source.gasPrice + source.l1Fee.redeem, market.ethUsd) * REFUND_TIP_MULTIPLE;
      const bounded = tip < policy.minRefundTip ? policy.minRefundTip : tip > policy.maxRefundTip ? policy.maxRefundTip : tip;
      return bounded < input.amountIn ? bounded : input.amountIn;
    })(),
  };
}

/**
 * The reverse route: the depositor locks QUSDC on QIE themselves, the filler fills USDC on Base, the depositor's claim
 * key claims there, and the filler redeems the QUSDC on QIE. So the filler pays Base gas for the fill (with its L1 data
 * fee) and QIE gas for the redemption; the claim grant and any gas drop are ETH on Base. There is no rebalancing line:
 * a departure moves inventory the opposite way to an arrival, back toward where arrivals need it.
 */
function priceDeparture(policy: Policy, market: Market, destinationGasPrice: bigint, input: PriceInput): Priced {
  const safety = (usdc: bigint) => bps(usdc, policy.costSafetyBps);
  const units = claimUnits(input.kind, input.actionGas);
  // The fill and the claim each carry the whole intent as calldata, so each pays the L1 data fee a lock does.
  const l1 = market.baseL1Fee.lock;
  const atLeast = (wei: bigint) => (wei > policy.minClaimantGas ? wei : policy.minClaimantGas);
  const gasDrop = input.gasDrop ? policy.gasDrop : 0n;
  const costs: QuoteCosts = {
    sourceGas: safety(usdcFor(GAS_UNITS.redeem * market.qieGasPrice, market.qieUsd)),
    destinationGas: safety(usdcFor(GAS_UNITS.fill * market.baseGasPrice + l1, market.ethUsd)),
    claimGas: usdcFor(atLeast(units * market.baseGasPrice * 2n + l1 * 2n), market.ethUsd),
    gasDrop: usdcFor(gasDrop, market.ethUsd),
    rebalancing: 0n,
    margin: (() => {
      const proportional = bps(input.amountIn, policy.marginBps);
      return proportional > policy.minMargin ? proportional : policy.minMargin;
    })(),
  };
  return {
    costs,
    fee: costs.sourceGas + costs.destinationGas + costs.claimGas + costs.gasDrop + costs.rebalancing + costs.margin,
    gasDrop,
    claimantGas: atLeast(units * destinationGasPrice * 2n + l1 * 2n),
    networkCosts: costs.sourceGas + costs.destinationGas + costs.claimGas,
    refundTip: (() => {
      const tip = usdcFor(GAS_UNITS.refund * market.qieGasPrice, market.qieUsd) * REFUND_TIP_MULTIPLE;
      const bounded = tip < policy.minRefundTip ? policy.minRefundTip : tip > policy.maxRefundTip ? policy.maxRefundTip : tip;
      return bounded < input.amountIn ? bounded : input.amountIn;
    })(),
  };
}
