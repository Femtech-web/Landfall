import { ActionKind, INTENT_VERSION, type Intent } from "@landfall/protocol";
import type { Hex } from "viem";
import { zeroAddress, zeroHash } from "viem";
import { describe, expect, it } from "vitest";

import { intentEconomics, summarize } from "../src/economics.js";
import { usdcFor } from "../src/pricing.js";
import type { IntentRecord, Spend } from "../src/store.js";

const PRICES = {
  ethUsd: 2_000,
  qieUsd: 0.2,
  baseGasPrice: 10_000_000n,
  baseL1Fee: { lock: 10_000_000_000n, redeem: 1_000_000_000n },
  qieGasPrice: 1_000_000_000n,
  ethereumGasPrice: 50_000_000n,
};
const intent: Intent = {
  version: INTENT_VERSION,
  route: { srcChainId: 8453n, srcEscrow: zeroAddress, dstChainId: 1990n, dstExecutor: zeroAddress, filler: zeroAddress, fillerPayout: zeroAddress },
  source: { depositor: zeroAddress, token: zeroAddress, amountIn: 2_000_000n, refundTo: zeroAddress, maxRefundTip: 50_000n },
  destination: { token: zeroAddress, amountOut: 1_985_000n, gasDrop: 10n ** 16n, gasDropTo: zeroAddress, claimantGas: 10n ** 15n, claimant: zeroAddress, fallbackRecipient: zeroAddress },
  action: { kind: ActionKind.Arrive, recipient: zeroAddress, name: "", adapter: zeroAddress, dataHash: zeroHash, gasLimit: 0n },
  timing: { validAfter: 0n, lockDeadline: 1n, fillDeadline: 2n, dstExpiry: 3n, srcExpiry: 4n },
  hashlock: zeroHash,
  salt: zeroHash,
};
const spend = (purpose: Spend["purpose"], gasUsed: bigint, ok = true, value = 0n): Spend => ({
  purpose,
  chain: purpose === "fill" || purpose === "fillRefund" || purpose === "claimResubmission" ? "destination" : "source",
  tx: "0x01" as Hex,
  ok,
  gasUsed,
  gasPrice: 7n,
  l1Fee: 0n,
  value,
  at: 0,
});
const record = (status: IntentRecord["status"], spends: Spend[]): IntentRecord => ({
  id: `0x${status.padEnd(64, "0")}` as Hex,
  intent,
  signature: "0x",
  actionData: "0x",
  status,
  lockTx: null,
  fillTx: null,
  settleTx: null,
  redeemTx: null,
  refundTxs: [],
  secret: null,
  error: null,
  pricesAt: PRICES,
  spend: spends,
  createdAt: 0,
  updatedAt: 0,
});

describe("economics: the filler's books from its own receipts", () => {
  it("a completed intent earns its fee, and pays Base gas, QIE gas, the claim grant and the gas drop", () => {
    const e = intentEconomics(record("redeemed", [spend("lock", 270_000n), spend("fill", 210_000n, true, 11n * 10n ** 15n), spend("redeem", 80_000n)]), PRICES, false);
    expect(e.revenue).toBe(15_000n);
    // Mainnet-equivalent: testnet gas units at mainnet gas prices, plus Base's L1 fee bounds.
    expect(e.actual.sourceGas).toBe(usdcFor(270_000n * PRICES.baseGasPrice + PRICES.baseL1Fee.lock, 2_000) + usdcFor(80_000n * PRICES.baseGasPrice + PRICES.baseL1Fee.redeem, 2_000));
    expect(e.actual.destinationGas).toBe(usdcFor(210_000n * PRICES.qieGasPrice, 0.2));
    expect(e.actual.claimGas).toBe(usdcFor(10n ** 15n, 0.2));
    expect(e.actual.gasDrop).toBe(usdcFor(10n ** 16n, 0.2));
    expect(e.net).toBe(e.revenue - e.actual.sourceGas - e.actual.destinationGas - e.actual.claimGas - e.actual.gasDrop);
  });

  it("an unwound intent earns the refund tip, gets its gas drop back, and loses the claim grant", () => {
    const e = intentEconomics(record("expired", [spend("lock", 270_000n), spend("fill", 210_000n, true, 11n * 10n ** 15n), spend("fillRefund", 60_000n), spend("lockRefund", 60_000n)]), PRICES, false);
    expect(e.revenue).toBe(50_000n);
    expect(e.actual.gasDrop).toBe(0n);
    expect(e.actual.claimGas).toBe(usdcFor(10n ** 15n, 0.2));
  });

  it("a transaction that reverted still costs its gas, booked as failed", () => {
    const e = intentEconomics(record("filled", [spend("lock", 270_000n), spend("fill", 211_888n, false)]), PRICES, false);
    expect(e.actual.failed).toBe(usdcFor(211_888n * PRICES.qieGasPrice, 0.2));
    expect(e.actual.claimGas).toBe(0n);
  });

  it("values mainnet receipts at their own gas price and L1 fee", () => {
    const own = { ...spend("lock", 270_000n), gasPrice: 6_000_000n, l1Fee: 5_000_000_000n };
    const e = intentEconomics(record("locked", [own]), PRICES, true);
    expect(e.actual.sourceGas).toBe(usdcFor(270_000n * 6_000_000n + 5_000_000_000n, 2_000));
  });

  it("totals the books: fees, tips, costs by line, and net before and after the rebalancing reserve", () => {
    const quoted = { sourceGas: 9_000n, destinationGas: 100n, claimGas: 300n, gasDrop: 2_000n, rebalancing: 1_000n, margin: 2_600n };
    const done = { ...record("redeemed", [spend("lock", 270_000n), spend("fill", 210_000n, true, 11n * 10n ** 15n), spend("redeem", 80_000n)]), quoted };
    const unwound = record("expired", [spend("lock", 270_000n), spend("fill", 210_000n, true, 11n * 10n ** 15n), spend("fillRefund", 60_000n), spend("lockRefund", 60_000n)]);
    const books = summarize([done, unwound], "testnet", PRICES);
    expect(books.valuation).toBe("mainnet-equivalent");
    expect(books.intents).toEqual({ total: 2, completed: 1, unwound: 1, open: 0 });
    expect(books.revenue).toEqual({ fees: 15_000n, tips: 50_000n, total: 65_000n });
    expect(books.quoted).toEqual(quoted);
    expect(books.net.beforeRebalancing).toBe(books.revenue.total - books.costs.total);
    expect(books.net.afterRebalancingReserve).toBe(books.net.beforeRebalancing - quoted.rebalancing);
  });
});
