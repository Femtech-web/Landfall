import { ActionKind, INTENT_VERSION, type Intent } from "@landfall/protocol";
import type { Quote, QuoteRequest } from "@landfall/sdk";
import { type Address, type Hex, isAddressEqual, keccak256, zeroAddress } from "viem";

import type { NetworkConfig } from "./config.js";
import type { Market } from "./market.js";
import type { Priced } from "./pricing.js";

export class Rejected extends Error {
  override readonly name = "Rejected";
}

function refundTipFor(config: NetworkConfig, amountIn: bigint): bigint {
  const twentieth = amountIn / 20n;
  return twentieth < config.policy.maxRefundTip ? twentieth : config.policy.maxRefundTip;
}

/** The filler's quote for a request, priced from its costs (`priced`), or a rejection explaining why it will not fill. */
export function quote(
  config: NetworkConfig,
  accounts: { filler: Address; fillerPayout: Address },
  request: QuoteRequest,
  available: bigint,
  now: number,
  priced: Priced,
  market: Market,
): Quote {
  const p = config.policy;
  if (request.srcChainId !== config.source.chainId) throw new Rejected("unsupported source chain");
  if (request.amountIn < p.minAmount || request.amountIn > p.maxAmount) {
    throw new Rejected(`amount must be between ${p.minAmount} and ${p.maxAmount} (6 decimals)`);
  }
  const action = request.action;
  if (action.kind === "arrive" && isAddressEqual(action.recipient, zeroAddress)) throw new Rejected("recipient required");
  if (action.kind === "pay" && action.name.trim().length === 0) throw new Rejected("QIE ID required");
  if (action.kind === "action") {
    if (!config.destination.adapters.some((a) => isAddressEqual(a, action.adapter))) throw new Rejected("adapter not supported");
    if (action.gasLimit > p.maxActionGas) throw new Rejected("action gas limit too high");
  }

  if (priced.fee >= request.amountIn) throw new Rejected("amount is too small to cover the network costs");
  const amountOut = request.amountIn - priced.fee;
  if (amountOut > available) throw new Rejected("insufficient filler inventory");
  return {
    filler: accounts.filler,
    fillerPayout: accounts.fillerPayout,
    amountIn: request.amountIn,
    amountOut,
    gasDrop: priced.gasDrop,
    claimantGas: priced.claimantGas,
    maxRefundTip: refundTipFor(config, request.amountIn),
    windows: p.windows,
    expiresAt: now + p.quoteTtl,
    costs: priced.costs,
    prices: { ethUsd: market.ethUsd, qieUsd: market.qieUsd, at: market.at },
  };
}

/**
 * Accept a signed intent only if it is one this filler would have quoted: our route and payout, a fee that still
 * covers its costs re-priced now (`priced`, allowing the network part to have moved by a quarter since the quote),
 * bounded gas grants, an allowlisted action with matching call data, and enough time left to lock and fill it.
 */
export function validateIntent(
  config: NetworkConfig,
  accounts: { filler: Address; fillerPayout: Address },
  intent: Intent,
  actionData: Hex,
  now: number,
  priced: Priced,
): void {
  const p = config.policy;
  const { route, source, destination, action, timing } = intent;
  const same = (a: Address, b: Address) => isAddressEqual(a, b);

  if (intent.version !== INTENT_VERSION) throw new Rejected("unsupported intent version");
  if (route.srcChainId !== BigInt(config.source.chainId) || !same(route.srcEscrow, config.source.escrow)) {
    throw new Rejected("intent is for a different source escrow");
  }
  if (route.dstChainId !== BigInt(config.destination.chainId) || !same(route.dstExecutor, config.destination.executor)) {
    throw new Rejected("intent is for a different executor");
  }
  if (!same(route.filler, accounts.filler) || !same(route.fillerPayout, accounts.fillerPayout)) {
    throw new Rejected("intent names a different filler");
  }
  if (!same(source.token, config.source.usdc) || !same(destination.token, config.destination.qusdc)) {
    throw new Rejected("unsupported tokens");
  }
  if (source.amountIn < p.minAmount || source.amountIn > p.maxAmount) throw new Rejected("amount out of range");
  if (source.amountIn - destination.amountOut < priced.fee - priced.networkCosts / 4n) throw new Rejected("fee does not cover the costs");
  if (destination.gasDrop > p.gasDrop) throw new Rejected("gas drop exceeds the policy");
  const maxGrant = priced.claimantGas * 2n < p.maxClaimantGas ? priced.claimantGas * 2n : p.maxClaimantGas;
  if (destination.claimantGas > maxGrant) throw new Rejected("claim gas grant exceeds the quote");
  if (source.maxRefundTip > refundTipFor(config, source.amountIn)) throw new Rejected("refund tip exceeds quote");

  if (action.kind === ActionKind.Action) {
    if (!config.destination.adapters.some((a) => same(a, action.adapter))) throw new Rejected("adapter not supported");
    if (action.gasLimit > p.maxActionGas) throw new Rejected("action gas limit too high");
    if (keccak256(actionData) !== action.dataHash) throw new Rejected("action data does not match the intent");
  } else if (actionData !== "0x") {
    throw new Rejected("unexpected action data");
  }

  if (Number(timing.lockDeadline) <= now + 15) throw new Rejected("authorization expires too soon to lock");
  if (Number(timing.fillDeadline) <= now + 30) throw new Rejected("too little time left to fill");
}
