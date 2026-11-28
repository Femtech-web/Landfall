import { describe, expect, it } from "vitest";

import { POLICIES } from "../src/config.js";
import { FALLBACK, LiveMarket, type MarketReaders } from "../src/market.js";
import { price } from "../src/pricing.js";

function harness() {
  let now = 1_000_000_000_000;
  const calls: Record<string, number> = {};
  const failing = new Set<string>();
  const reader =
    <T>(name: string, value: T) =>
    async () => {
      calls[name] = (calls[name] ?? 0) + 1;
      if (failing.has(name)) throw new Error(`${name} down`);
      return value;
    };
  const readers: MarketReaders = {
    ethUsd: reader("ethUsd", 1_700),
    qieUsd: reader("qieUsd", 0.16),
    baseGasPrice: reader("baseGasPrice", 6_000_000n),
    baseL1Fee: async (bytes) => reader("baseL1Fee", bytes * 10_000n)(),
    qieGasPrice: reader("qieGasPrice", 1_125_000_000n),
    ethereumGasPrice: reader("ethereumGasPrice", 54_000_000n),
    sourceGas: async (chainId) => reader(`sourceGas:${chainId}`, { gasPrice: 100_000_000n, l1Fee: { lock: 0n, redeem: 0n } })(),
  };
  const market = new LiveMarket({ readers, now: () => now, ttlMs: 60_000, staleMs: 30 * 60_000 });
  return { market, readers, now: () => now, calls, failing, advance: (ms: number) => (now += ms) };
}

describe("market data: cached, stale-aware, never optimistic", () => {
  it("serves a cached reading within its lifetime, then refreshes", async () => {
    const h = harness();
    await h.market.read();
    await h.market.read();
    expect(h.calls.qieUsd).toBe(1);
    h.advance(61_000);
    await h.market.read();
    expect(h.calls.qieUsd).toBe(2);
  });

  it("answers other callers from a recent reading while one caller refreshes and waits for it", async () => {
    const h = harness();
    let hold: Promise<void> | null = null;
    const readers = {
      ...h.readers,
      qieUsd: async () => {
        if (hold) await hold;
        return h.readers.qieUsd();
      },
    };
    const market = new LiveMarket({ readers, now: h.now, ttlMs: 60_000, serveStaleMs: 5 * 60_000 });
    const first = await market.read();
    h.advance(61_000);
    let release!: () => void;
    hold = new Promise((r) => (release = r));
    const refresher = market.read();
    expect(await market.read()).toBe(first);
    release();
    expect((await refresher).at).toBeGreaterThan(first.at);
  });

  it("abandons a refresh that never settles and answers from the last reading, then refreshes again", async () => {
    const h = harness();
    let stall = false;
    const readers = {
      ...h.readers,
      qieUsd: async () => {
        if (stall) await new Promise(() => undefined);
        return h.readers.qieUsd();
      },
    };
    const market = new LiveMarket({ readers, now: h.now, ttlMs: 60_000, serveStaleMs: 5 * 60_000, refreshTimeoutMs: 50 });
    const first = await market.read();
    h.advance(61_000);
    stall = true;
    expect(await market.read()).toBe(first);
    stall = false;
    expect((await market.read()).at).toBeGreaterThan(first.at);
  });

  it("replaces a failed source with its last good value while that is fresh, and says so", async () => {
    const h = harness();
    await h.market.read();
    h.failing.add("qieUsd");
    h.advance(61_000);
    const m = await h.market.read();
    expect(m.qieUsd).toBe(0.16);
    expect(m.degraded).toEqual(["qieUsd"]);
  });

  it("falls back to conservative values once the last good one is stale", async () => {
    const h = harness();
    await h.market.read();
    h.failing.add("qieUsd");
    h.failing.add("ethUsd");
    h.advance(31 * 60_000);
    const m = await h.market.read();
    expect(m.qieUsd).toBe(FALLBACK.qieUsd);
    expect(m.ethUsd).toBe(FALLBACK.ethUsd);
    expect(m.degraded.sort()).toEqual(["ethUsd", "qieUsd"]);
  });

  it("prices higher on fallbacks than on a normal market: a dead feed can only overcharge, never undercharge", async () => {
    const h = harness();
    const live = await h.market.read();
    const input = { kind: "arrive" as const, amountIn: 2_000_000n, actionGas: 0n, gasDrop: true };
    const onLive = price(POLICIES.mainnet, live, live.qieGasPrice, input);
    const onFallback = price(POLICIES.mainnet, { ...FALLBACK, at: live.at, degraded: ["all"] }, live.qieGasPrice, input);
    expect(onFallback.fee).toBeGreaterThan(onLive.fee);
    for (const key of ["sourceGas", "destinationGas", "claimGas", "gasDrop", "rebalancing"] as const) {
      expect(onFallback.costs[key]).toBeGreaterThanOrEqual(onLive.costs[key]);
    }
  });
});
