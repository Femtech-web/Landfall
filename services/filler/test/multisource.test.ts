import type { AddressInfo } from "node:net";

import { serve } from "@hono/node-server";
import { sourceEscrowAbi } from "@landfall/protocol";
import { HttpRelayer, LandfallClient, MemoryStore, type Session } from "@landfall/sdk";
import { ACCOUNTS, type Deployment, KEYS, type LocalChain, deployLandfall, deploySource, startChain, startProxy, wallet } from "@landfall/testkit";
import { type Address, createPublicClient, erc20Abi, http } from "viem";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../src/api.js";
import { connect } from "../src/chains.js";
import type { NetworkConfig, SourceConfig } from "../src/config.js";
import { Engine } from "../src/engine.js";
import { FixedMarket } from "../src/market.js";
import { sqliteFile } from "../src/node.js";
import { Store } from "../src/store.js";

let base: LocalChain;
let ethereum: LocalChain;
let qie: LocalChain;
let d: Deployment;
let eth: { usdc: Address; escrow: Address };
let store: Store;
let engine: Engine;
let server: ReturnType<typeof serve>;
let apiUrl: string;

const RECIPIENT = "0x00000000000000000000000000000000000c0ffe" as Address;
// Ethereum's gas at 0.2 gwei against Base's 0.01 gwei: a quote must follow the chain it locks on.
const market = new FixedMarket({
  ethUsd: 2_000,
  qieUsd: 0.2,
  baseGasPrice: 10_000_000n,
  baseL1Fee: { lock: 10_000_000_000n, redeem: 1_000_000_000n },
  qieGasPrice: 1_000_000_000n,
  ethereumGasPrice: 50_000_000n,
  sources: { 1: { gasPrice: 200_000_000n, l1Fee: { lock: 0n, redeem: 0n } } },
});

function client(chain: LocalChain, source: { usdc: Address; escrow: Address }): LandfallClient {
  return new LandfallClient({
    endpoints: {
      source: { chainId: chain.chainId, rpcUrls: [chain.url], escrow: source.escrow },
      qie: { chainId: qie.chainId, rpcUrls: [qie.url], executor: d.executor },
    },
    usdcDomain: { name: "USD Coin", version: "2", chainId: chain.chainId, verifyingContract: source.usdc },
    qusdc: d.qusdc,
    qieIds: { free: d.freeIds, paid: d.paidIds },
    relayer: new HttpRelayer(apiUrl),
    store: new MemoryStore(),
    maxFlatFee: 2_000_000n,
  });
}

async function signed(c: LandfallClient, chain: LocalChain): Promise<Session> {
  const session = await c.prepare({ depositor: ACCOUNTS.depositor.address, amountIn: 2_000_000n, action: { kind: "arrive", recipient: RECIPIENT }, fallbackRecipient: ACCOUNTS.depositor.address, acceptFallback: false });
  const depositor = wallet(chain, ACCOUNTS.depositor);
  return c.attachSignature(session.id, await depositor.signTypedData({ ...c.authorization(session), account: depositor.account }));
}

const balanceOf = (chain: LocalChain, token: Address, owner: Address) =>
  createPublicClient({ transport: http(chain.url) }).readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });

beforeAll(async () => {
  [base, ethereum, qie] = await Promise.all([startChain(8453), startChain(1), startChain(1990)]);
  d = await deployLandfall(base, qie);
  eth = await deploySource(ethereum);
  const sourceOn = (chain: LocalChain, s: { usdc: Address; escrow: Address }): SourceConfig => ({ chainId: chain.chainId, rpcUrls: [chain.url], escrow: s.escrow, usdc: s.usdc, confirmations: 1, fromBlock: 0n });
  const config: NetworkConfig = {
    network: "local",
    source: sourceOn(base, d),
    sources: [sourceOn(base, d), sourceOn(ethereum, eth)],
    destination: { chainId: 1990, rpcUrls: [qie.url], executor: d.executor, qusdc: d.qusdc, adapters: [d.sinkAdapter, d.revertingAdapter], fromBlock: 0n },
    policy: {
      marginBps: 10n, minMargin: 2_000n, rebalanceBatch: 25_000_000n, costSafetyBps: 15_000n, minAmount: 100_000n, maxAmount: 100_000_000n,
      gasDrop: 10n ** 16n, minClaimantGas: 10n ** 15n, maxClaimantGas: 10n ** 17n, minRefundTip: 2_000n, maxRefundTip: 50_000n, maxActionGas: 500_000n,
      windows: { lock: 600, fill: 300, claim: 1_500, settlementGap: 10_800 },
      quoteTtl: 120,
    },
  };
  store = new Store(sqliteFile(":memory:"));
  engine = new Engine({ config, store, clients: connect(config, { filler: KEYS.filler, operator: KEYS.operator }), market, log: () => undefined });
  server = serve({ fetch: createApi(engine, config).fetch, port: 0 });
  await new Promise((r) => server.once("listening", r));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server?.close();
  base?.stop();
  ethereum?.stop();
  qie?.stop();
});

describe("several source chains, one filler", () => {
  it("serves a second source chain end to end: priced at its own gas, locked, filled on QIE and redeemed there", async () => {
    const onBase = await client(base, d).prepare({ depositor: ACCOUNTS.depositor.address, amountIn: 2_000_000n, action: { kind: "arrive", recipient: RECIPIENT }, fallbackRecipient: ACCOUNTS.depositor.address, acceptFallback: false });
    const c = client(ethereum, eth);
    const session = await signed(c, ethereum);
    expect(session.costs!.sourceGas).toBeGreaterThan(onBase.costs!.sourceGas);

    await c.submit(session.id);
    expect(store.get(session.id)!.status).toBe("locked");
    const lock = await createPublicClient({ transport: http(ethereum.url) }).readContract({ address: eth.escrow, abi: sourceEscrowAbi, functionName: "locks", args: [session.id] });
    expect(lock[0]).toBe(1);

    await engine.tick();
    expect(store.get(session.id)!.status).toBe("filled");
    expect((await c.step(session.id)).decision.action).toBe("reveal");
    expect((await c.step(session.id)).decision).toEqual({ action: "done", result: "settled" });

    const before = await balanceOf(ethereum, eth.usdc, ACCOUNTS.filler.address);
    await engine.tick();
    expect(store.get(session.id)!.status).toBe("redeemed");
    expect((await balanceOf(ethereum, eth.usdc, ACCOUNTS.filler.address)) - before).toBe(2_000_000n);
    expect(await balanceOf(qie, d.qusdc, RECIPIENT)).toBe(session.intent.destination.amountOut);

    const sourceSpends = store.get(session.id)!.spend!.filter((s) => s.chain === "source");
    expect(sourceSpends.map((s) => [s.purpose, s.chainId])).toEqual([["lock", 1], ["redeem", 1]]);
  });

  it("reports a source chain whose endpoint stalls as unreachable, instead of stalling its health report", async () => {
    const stalled = await startProxy(ethereum.url);
    try {
      const config = { ...engine["o"].config };
      const sources = config.sources!.map((s) => (s.chainId === 1 ? { ...s, rpcUrls: [stalled.url] } : s));
      const quiet = new Engine({ config: { ...config, sources }, store, clients: connect({ ...config, sources }, { filler: KEYS.filler, operator: KEYS.operator }), market, log: () => undefined, chainTimeoutMs: 300 });
      stalled.mode = "hang";
      const started = Date.now();
      const health = await quiet.health();
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(health.sources.find((s) => s.chainId === 8453)).toHaveProperty("block");
      expect(health.sources.find((s) => s.chainId === 1)).toMatchObject({ error: "no answer within 300 ms" });
    } finally {
      await stalled.close();
    }
  });

  it("refuses a chain it does not serve, and an intent whose escrow belongs to another chain", async () => {
    const unknown = await fetch(`${apiUrl}/v1/quote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ srcChainId: 42161, depositor: ACCOUNTS.depositor.address, amountIn: { $bigint: "2000000" }, action: { kind: "arrive", recipient: RECIPIENT } }),
    });
    expect(unknown.status).toBe(422);
    expect(await unknown.text()).toMatch(/unsupported source chain/);

    // Fresh local chains deploy at the same nonces, so both real escrows share an address; name one the filler does not
    // know for this chain. It refuses before locking anything.
    const c = client(ethereum, { usdc: eth.usdc, escrow: "0x000000000000000000000000000000000000e5c0" });
    const session = await signed(c, ethereum);
    await expect(c.submit(session.id)).rejects.toThrow(/different source escrow/);
    expect(store.get(session.id)).toBeNull();
  });
});
