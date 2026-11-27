import type { QuoteCosts } from "@landfall/sdk";

import type { Market } from "./market.js";
import { pricedChainId } from "./config.js";
import { sourceGasOf, usdcFor } from "./pricing.js";
import type { IntentRecord, Spend } from "./store.js";

type Prices = Omit<Market, "at" | "degraded">;

export interface ActualCosts {
  /** Base gas (and L1 data fees) of successful locks, redemptions and lock refunds. */
  sourceGas: bigint;
  /** QIE gas of successful fills, fill refunds and claim resubmissions. */
  destinationGas: bigint;
  /** QIE granted to depositors' claim keys. It never comes back. */
  claimGas: bigint;
  /** QIE delivered for gas, net of gas drops returned by fill refunds. */
  gasDrop: bigint;
  /** Gas of transactions that were mined but reverted. */
  failed: bigint;
}

export interface IntentEconomics {
  id: string;
  status: IntentRecord["status"];
  amountIn: bigint;
  /** The fee, earned once the filler redeemed; or the refund tip the keeper earned on an unwind. */
  revenue: bigint;
  quoted: QuoteCosts | null;
  actual: ActualCosts;
  net: bigint;
}

export interface EconomicsSummary {
  network: string;
  /**
   * "actual": mainnet receipts at their own gas prices. "mainnet-equivalent": testnet gas units valued at the mainnet
   * gas and token prices of the moment, since testnet gas prices are artificial.
   */
  valuation: "actual" | "mainnet-equivalent";
  intents: { total: number; completed: number; unwound: number; open: number };
  revenue: { fees: bigint; tips: bigint; total: bigint };
  costs: ActualCosts & { total: bigint };
  /** What completed intents' fees set aside for each cost line, to compare with `costs`. */
  quoted: Omit<QuoteCosts, "rebalancing" | "margin"> & { rebalancing: bigint; margin: bigint };
  /** Revenue minus the network costs actually paid, and after reserving the quoted rebalancing for future cycles. */
  net: { beforeRebalancing: bigint; afterRebalancingReserve: bigint };
  perIntent: IntentEconomics[];
}

const zero = (): ActualCosts => ({ sourceGas: 0n, destinationGas: 0n, claimGas: 0n, gasDrop: 0n, failed: 0n });

/** What a transaction cost in USDC base units, under the summary's valuation. */
/** Which side of an intent runs on QIE: the destination for an arrival, the source for a departure. */
const onQie = (spend: Spend, depart: boolean) => (spend.chain === "destination") !== depart;

function gasCost(spend: Spend, prices: Prices, actual: boolean, depart = false): bigint {
  const qie = onQie(spend, depart);
  if (actual) return usdcFor(spend.gasUsed * spend.gasPrice + spend.l1Fee, qie ? prices.qieUsd : prices.ethUsd);
  if (qie) return usdcFor(spend.gasUsed * prices.qieGasPrice, prices.qieUsd);
  // Testnet gas units at the matching mainnet's prices; a chain the market did not price falls back to Base's.
  const gas = (() => {
    try {
      return sourceGasOf(prices as Market, pricedChainId(spend.chainId ?? 8453));
    } catch {
      return { gasPrice: prices.baseGasPrice, l1Fee: prices.baseL1Fee };
    }
  })();
  const wei = spend.gasUsed * gas.gasPrice + (spend.purpose === "lock" ? gas.l1Fee.lock : gas.l1Fee.redeem);
  return usdcFor(wei, prices.ethUsd);
}

export function intentEconomics(record: IntentRecord, current: Prices, actual: boolean, depart = false): IntentEconomics {
  const prices = record.pricesAt ?? current;
  const costs = zero();
  let revenue = 0n;
  const { intent } = record;
  for (const spend of record.spend ?? []) {
    const gas = gasCost(spend, prices, actual, depart);
    // The claim grant and the gas drop are paid in the destination chain's native token.
    const destinationUsd = depart ? prices.ethUsd : prices.qieUsd;
    if (!spend.ok) {
      costs.failed += gas;
      continue;
    }
    if (spend.chain === "source") costs.sourceGas += gas;
    else costs.destinationGas += gas;
    if (spend.purpose === "fill") {
      costs.claimGas += usdcFor(intent.destination.claimantGas, destinationUsd);
      costs.gasDrop += usdcFor(intent.destination.gasDrop, destinationUsd);
    }
    // A fill refund returns the QUSDC and the gas drop to the filler; the claim grant stays with the claim key.
    if (spend.purpose === "fillRefund") costs.gasDrop -= usdcFor(intent.destination.gasDrop, destinationUsd);
    if (spend.purpose === "redeem") revenue += intent.source.amountIn - intent.destination.amountOut;
    // A refund sent by anyone but the depositor earns min(maxRefundTip, amount) (SourceEscrow.refund).
    if (spend.purpose === "lockRefund") revenue += intent.source.maxRefundTip < intent.source.amountIn ? intent.source.maxRefundTip : intent.source.amountIn;
  }
  const total = costs.sourceGas + costs.destinationGas + costs.claimGas + costs.gasDrop + costs.failed;
  return { id: record.id, status: record.status, amountIn: intent.source.amountIn, revenue, quoted: record.quoted ?? null, actual: costs, net: revenue - total };
}

/** The filler's books from its own receipts: what intents earned against what they actually cost. */
export function summarize(records: IntentRecord[], network: "testnet" | "mainnet" | "local", current: Prices, direction: "arrive" | "depart" = "arrive"): EconomicsSummary {
  const actual = network === "mainnet";
  const perIntent = records.filter((r) => (r.spend?.length ?? 0) > 0).map((r) => intentEconomics(r, current, actual, direction === "depart"));
  const costs = { ...zero(), total: 0n };
  const quoted = { sourceGas: 0n, destinationGas: 0n, claimGas: 0n, gasDrop: 0n, rebalancing: 0n, margin: 0n };
  let fees = 0n;
  let tips = 0n;
  for (const e of perIntent) {
    for (const key of ["sourceGas", "destinationGas", "claimGas", "gasDrop", "failed"] as const) costs[key] += e.actual[key];
    if (e.status === "redeemed") {
      fees += e.revenue;
      if (e.quoted) for (const key of Object.keys(quoted) as (keyof typeof quoted)[]) quoted[key] += e.quoted[key];
    } else tips += e.revenue;
  }
  costs.total = costs.sourceGas + costs.destinationGas + costs.claimGas + costs.gasDrop + costs.failed;
  const revenue = { fees, tips, total: fees + tips };
  return {
    network,
    valuation: actual ? "actual" : "mainnet-equivalent",
    intents: {
      total: perIntent.length,
      completed: perIntent.filter((e) => e.status === "redeemed").length,
      unwound: perIntent.filter((e) => e.status === "expired").length,
      open: perIntent.filter((e) => e.status !== "redeemed" && e.status !== "expired" && e.status !== "rejected").length,
    },
    revenue,
    costs,
    quoted,
    net: { beforeRebalancing: revenue.total - costs.total, afterRebalancingReserve: revenue.total - costs.total - quoted.rebalancing },
    perIntent,
  };
}
