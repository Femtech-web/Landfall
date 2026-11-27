import { ActionKind, INTENT_VERSION, type Intent } from "@landfall/protocol";
import type { QuoteRequest } from "@landfall/sdk";
import { type Address, keccak256, zeroAddress, zeroHash } from "viem";
import { describe, expect, it } from "vitest";

import type { NetworkConfig } from "../src/config.js";
import type { Market } from "../src/market.js";
import { Rejected, quote, validateIntent } from "../src/policy.js";
import { type PriceInput, claimUnits, price, rebalanceCycleCost, usdcFor } from "../src/pricing.js";

const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;
const ACCOUNTS = { filler: a(1), fillerPayout: a(1) };
const NOW = 1_000_000;

const config: NetworkConfig = {
  network: "local",
  source: { chainId: 84532, rpcUrls: [""], escrow: a(10), usdc: a(11), confirmations: 1, fromBlock: 0n },
  destination: { chainId: 1983, rpcUrls: [""], executor: a(20), qusdc: a(21), adapters: [a(30)], fromBlock: 0n },
  policy: {
    marginBps: 10n,
    minMargin: 2_000n,
    rebalanceBatch: 25_000_000n,
    costSafetyBps: 15_000n,
    minAmount: 100_000n,
    maxAmount: 50_000_000n,
    gasDrop: 10n ** 16n,
    minClaimantGas: 10n ** 14n,
    maxClaimantGas: 10n ** 16n,
    minRefundTip: 2_000n,
    maxRefundTip: 50_000n,
    maxActionGas: 500_000n,
    windows: { lock: 300, fill: 300, claim: 600, settlementGap: 660 },
    quoteTtl: 120,
  },
};

const MARKET: Market = {
  ethUsd: 2_000,
  qieUsd: 0.2,
  baseGasPrice: 10_000_000n,
  baseL1Fee: { lock: 10_000_000_000n, redeem: 1_000_000_000n },
  qieGasPrice: 1_000_000_000n,
  ethereumGasPrice: 50_000_000n,
  at: NOW,
  degraded: [],
};
const DEST_GAS_PRICE = 1_000_000_000n;
const priced = (input: Partial<PriceInput> = {}, market = MARKET, destGas = DEST_GAS_PRICE) =>
  price(config.policy, market, destGas, { kind: "arrive", amountIn: 10_000_000n, actionGas: 0n, gasDrop: true, ...input });
const quoteFor = (req: QuoteRequest, available = 10n ** 12n) =>
  quote(config, ACCOUNTS, req, available, NOW, priced({ amountIn: req.amountIn, kind: req.action.kind, gasDrop: req.gasDrop ?? req.action.kind === "arrive" }), MARKET);

const request = (overrides: Partial<QuoteRequest> = {}): QuoteRequest => ({
  srcChainId: 84532,
  depositor: a(99),
  amountIn: 10_000_000n,
  action: { kind: "arrive", recipient: a(98) },
  ...overrides,
});

function intent(): Intent {
  const q = quoteFor(request());
  return {
    version: INTENT_VERSION,
    route: { srcChainId: 84532n, srcEscrow: a(10), dstChainId: 1983n, dstExecutor: a(20), filler: a(1), fillerPayout: a(1) },
    source: { depositor: a(99), token: a(11), amountIn: q.amountIn, refundTo: a(99), maxRefundTip: q.maxRefundTip },
    destination: {
      token: a(21), amountOut: q.amountOut, gasDrop: q.gasDrop, gasDropTo: a(97),
      claimantGas: q.claimantGas, claimant: a(96), fallbackRecipient: a(97),
    },
    action: { kind: ActionKind.Arrive, recipient: a(98), name: "", adapter: zeroAddress, dataHash: zeroHash, gasLimit: 0n },
    timing: { validAfter: 0n, lockDeadline: BigInt(NOW + 300), fillDeadline: BigInt(NOW + 600), dstExpiry: BigInt(NOW + 1_200), srcExpiry: BigInt(NOW + 1_860) },
    hashlock: zeroHash,
    salt: zeroHash,
  };
}

describe("pricing: the fee is the sum of what the intent costs", () => {
  it("converts token amounts to USDC, rounding up", () => {
    expect(usdcFor(10n ** 18n, 1.5)).toBe(1_500_000n);
    expect(usdcFor(1n, 1)).toBe(1n);
    expect(usdcFor(0n, 1)).toBe(0n);
  });

  it("itemizes every cost, and the parts sum to the fee", () => {
    const p = priced();
    const c = p.costs;
    expect(c.sourceGas + c.destinationGas + c.claimGas + c.gasDrop + c.rebalancing + c.margin).toBe(p.fee);
    expect(p.networkCosts).toBe(c.sourceGas + c.destinationGas + c.claimGas);
    // Base: (lock 275k + redeem 90k) × 0.01 gwei + L1 fees, at $2,000/ETH, then the 1.5× safety.
    expect(c.sourceGas).toBe(10_983n);
    expect(c.gasDrop).toBe(usdcFor(config.policy.gasDrop, MARKET.qieUsd));
    // 10 USDC is 2/5 of the 25 USDC batch: its share of one cycle's cost, with the safety factor.
    const cycle = (rebalanceCycleCost(MARKET) * 15_000n + 9_999n) / 10_000n;
    expect(c.rebalancing).toBe((cycle * 10_000_000n + 25_000_000n - 1n) / 25_000_000n);
    expect(c.margin).toBe(10_000n);
  });

  it("charges for gas only when it is delivered: Arrive by default, other kinds on request", () => {
    expect(quoteFor(request()).gasDrop).toBe(config.policy.gasDrop);
    const pay = quoteFor(request({ action: { kind: "pay", name: "bola.qie" } }));
    expect(pay.gasDrop).toBe(0n);
    expect(pay.costs!.gasDrop).toBe(0n);
    const payWithGas = quoteFor(request({ action: { kind: "pay", name: "bola.qie" }, gasDrop: true }));
    expect(payWithGas.gasDrop).toBe(config.policy.gasDrop);
    expect(pay.amountOut - payWithGas.amountOut).toBe(payWithGas.costs!.gasDrop);
  });

  it("prices rebalancing from a live cycle: Ethereum gas drives it", () => {
    const busy = priced({}, { ...MARKET, ethereumGasPrice: MARKET.ethereumGasPrice * 10n });
    expect(busy.costs.rebalancing).toBeGreaterThan(priced().costs.rebalancing * 5n);
    expect(rebalanceCycleCost(MARKET)).toBeGreaterThan(0n);
  });

  it("moves with the market: higher gas prices cost more", () => {
    const pricier = priced({}, { ...MARKET, baseGasPrice: MARKET.baseGasPrice * 4n, qieGasPrice: MARKET.qieGasPrice * 4n });
    expect(pricier.costs.sourceGas).toBeGreaterThan(priced().costs.sourceGas);
    expect(pricier.costs.destinationGas).toBeGreaterThan(priced().costs.destinationGas);
  });

  it("sizes the claim grant from the destination's live gas price, with a floor", () => {
    expect(priced({ kind: "pay" }).claimantGas).toBe(claimUnits("pay", 0n) * DEST_GAS_PRICE * 2n);
    // QIE testnet charges 7 wei per gas: the grant falls back to the policy's floor.
    expect(priced({}, MARKET, 7n).claimantGas).toBe(config.policy.minClaimantGas);
    expect(claimUnits("action", 250_000n)).toBeGreaterThan(claimUnits("arrive", 0n));
  });

  it("sizes the refund tip from the refund's gas, not the amount: a depositor never pays a percentage for an unwind", () => {
    const small = priced({ amountIn: 500_000n });
    const large = priced({ amountIn: 50_000_000n });
    expect(small.refundTip).toBe(large.refundTip);
    expect(small.refundTip).toBeGreaterThanOrEqual(config.policy.minRefundTip);
    expect(small.refundTip).toBeLessThanOrEqual(config.policy.maxRefundTip);
    // A dead price feed's conservative stand-ins can raise it, but never past the cap.
    expect(priced({}, { ...MARKET, baseGasPrice: 10n ** 12n }).refundTip).toBe(config.policy.maxRefundTip);
  });

  it("refuses an amount too small to cover its costs", () => {
    const dust = request({ amountIn: 100_000n });
    expect(() => quote(config, ACCOUNTS, dust, 10n ** 12n, NOW, priced({ amountIn: 100_000n }, { ...MARKET, ethUsd: 10_000_000 }), MARKET)).toThrow(/too small/);
  });
});

describe("quote", () => {
  it("quotes amountIn minus the itemized fee, with the prices it used", () => {
    const q = quoteFor(request());
    expect(q.amountOut).toBe(10_000_000n - priced().fee);
    expect(q.prices).toEqual({ ethUsd: MARKET.ethUsd, qieUsd: MARKET.qieUsd, at: NOW });
    expect(q.maxRefundTip).toBe(priced().refundTip);
    expect(q.expiresAt).toBe(NOW + 120);
  });

  it.each([
    ["an unsupported source chain", request({ srcChainId: 1 }), /source chain/],
    ["an amount below the minimum", request({ amountIn: 99_999n }), /amount/],
    ["an amount above the cap", request({ amountIn: 50_000_001n }), /amount/],
    ["a zero recipient", request({ action: { kind: "arrive", recipient: zeroAddress } }), /recipient/],
    ["an empty QIE ID", request({ action: { kind: "pay", name: "  " } }), /QIE ID/],
    ["an unknown adapter", request({ action: { kind: "action", adapter: a(31), data: "0x", gasLimit: 1n } }), /adapter/],
    ["excessive action gas", request({ action: { kind: "action", adapter: a(30), data: "0x", gasLimit: 500_001n } }), /gas/],
  ])("rejects %s", (_label, req, message) => {
    expect(() => quoteFor(req)).toThrow(message);
  });

  it("refuses to quote beyond its inventory", () => {
    expect(() => quoteFor(request(), 10_000_000n - priced().fee - 1n)).toThrow(/inventory/);
  });
});

describe("validateIntent: accept only what the filler would have quoted", () => {
  const accept = (i: Intent, data: `0x${string}` = "0x", p = priced()) => validateIntent(config, ACCOUNTS, i, data, NOW, p);

  it("accepts its own quote", () => {
    expect(() => accept(intent())).not.toThrow();
  });

  it("tolerates network costs moving a little between quote and submission, not a fee below cost", () => {
    const moved = priced({}, { ...MARKET, baseGasPrice: (MARKET.baseGasPrice * 12n) / 10n });
    expect(() => accept(intent(), "0x", moved)).not.toThrow();
    const doubled = priced({}, { ...MARKET, baseGasPrice: MARKET.baseGasPrice * 3n, ethUsd: MARKET.ethUsd * 2 });
    expect(() => accept(intent(), "0x", doubled)).toThrow(/fee does not cover/);
  });

  it.each<[string, (i: Intent) => void, RegExp]>([
    ["another escrow", (i) => { i.route.srcEscrow = a(12); }, /source escrow/],
    ["another executor", (i) => { i.route.dstExecutor = a(22); }, /executor/],
    ["another filler", (i) => { i.route.filler = a(2); }, /filler/],
    ["a payout to someone else", (i) => { i.route.fillerPayout = a(2); }, /filler/],
    ["another token", (i) => { i.destination.token = a(23); }, /tokens/],
    ["a fee below cost", (i) => { i.destination.amountOut += priced().fee / 2n; }, /fee does not cover/],
    ["a larger gas drop", (i) => { i.destination.gasDrop = config.policy.gasDrop + 1n; }, /gas drop/],
    ["a claim grant beyond twice the live one", (i) => { i.destination.claimantGas = priced().claimantGas * 2n + 1n; }, /claim gas grant/],
    ["a refund tip beyond twice the live one", (i) => { i.source.maxRefundTip = priced().refundTip * 2n + config.policy.minRefundTip; }, /refund tip/],
    ["an authorization about to expire", (i) => { i.timing.lockDeadline = BigInt(NOW + 10); }, /expires too soon/],
    ["a fill deadline already too close", (i) => { i.timing.fillDeadline = BigInt(NOW + 20); }, /fill/],
    ["an unsupported version", (i) => { i.version = 2n; }, /version/],
  ])("rejects %s", (_label, tamper, message) => {
    const i = intent();
    tamper(i);
    expect(() => accept(i)).toThrow(message);
  });

  it("checks action call data against the intent's commitment", () => {
    const i = intent();
    i.action = { kind: ActionKind.Action, recipient: zeroAddress, name: "", adapter: a(30), dataHash: keccak256("0x01"), gasLimit: 100_000n };
    expect(() => accept(i, "0x01")).not.toThrow();
    expect(() => accept(i, "0x02")).toThrow(Rejected);
    expect(() => accept(intent(), "0x01")).toThrow(/unexpected action data/);
  });
});
