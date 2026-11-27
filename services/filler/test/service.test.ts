import type { AddressInfo } from "node:net";

import { serve } from "@hono/node-server";
import { destinationExecutorAbi, sourceEscrowAbi } from "@landfall/protocol";
import { HttpRelayer, LandfallClient, MemoryStore, type Session, fromJson, toJson } from "@landfall/sdk";
import {
  ACCOUNTS,
  type Deployment,
  KEYS,
  type LocalChain,
  deployLandfall,
  mockMetadataAbi,
  startChain,
  startProxy,
  wallet,
} from "@landfall/testkit";
import { type Address, type Hex, createPublicClient, createWalletClient, defineChain, encodeFunctionData, erc20Abi, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../src/api.js";
import { connect } from "../src/chains.js";
import type { NetworkConfig } from "../src/config.js";
import { Engine } from "../src/engine.js";
import { FixedMarket } from "../src/market.js";
import { sqliteFile } from "../src/node.js";
import { Store } from "../src/store.js";

let base: LocalChain;
let qie: LocalChain;
let d: Deployment;
let config: NetworkConfig;
let store: Store;
let engine: Engine;
let server: ReturnType<typeof serve>;
let apiUrl: string;
let offset = 0;
const events: string[] = [];

const RECIPIENT = "0x00000000000000000000000000000000000c0ffe" as Address;
const market = new FixedMarket({
  ethUsd: 2_000,
  qieUsd: 0.2,
  baseGasPrice: 10_000_000n,
  baseL1Fee: { lock: 10_000_000_000n, redeem: 1_000_000_000n },
  qieGasPrice: 1_000_000_000n,
  ethereumGasPrice: 50_000_000n,
});
const now = () => Math.floor(Date.now() / 1000) + offset;

async function warp(seconds: number) {
  await base.warp(seconds);
  await qie.warp(seconds);
  offset += seconds;
}

function newEngine(): Engine {
  return new Engine({
    config,
    store,
    clients: connect(config, { filler: KEYS.filler, operator: KEYS.operator }),
    market,
    log: (event, data) => {
      events.push(event);
      if (event === "tick.error") console.error("TICK_ERROR", JSON.stringify(data));
    },
    now,
  });
}

function client(): LandfallClient {
  return new LandfallClient({
    endpoints: {
      source: { chainId: base.chainId, rpcUrls: [base.url], escrow: d.escrow },
      qie: { chainId: qie.chainId, rpcUrls: [qie.url], executor: d.executor },
    },
    usdcDomain: { name: "USD Coin", version: "2", chainId: base.chainId, verifyingContract: d.usdc },
    qusdc: d.qusdc,
    qieIds: { free: d.freeIds, paid: d.paidIds },
    relayer: new HttpRelayer(apiUrl),
    store: new MemoryStore(),
    clock: now,
  });
}

async function signedSession(c: LandfallClient, action: Parameters<LandfallClient["prepare"]>[0]["action"] = { kind: "arrive", recipient: RECIPIENT }, amountIn = 2_000_000n): Promise<Session> {
  const session = await c.prepare({ depositor: ACCOUNTS.depositor.address, amountIn, action, fallbackRecipient: ACCOUNTS.depositor.address, acceptFallback: false });
  const depositor = wallet(base, ACCOUNTS.depositor);
  return c.attachSignature(session.id, await depositor.signTypedData({ ...c.authorization(session), account: depositor.account }));
}

const balanceOf = (chain: LocalChain, token: Address, owner: Address) =>
  createPublicClient({ transport: http(chain.url) }).readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });

beforeAll(async () => {
  base = await startChain(8453);
  qie = await startChain(1990);
  d = await deployLandfall(base, qie);
  const deployer = wallet(qie, ACCOUNTS.deployer);
  const registered = await deployer.writeContract({ address: d.freeIds, abi: mockMetadataAbi, functionName: "set", args: ["bola.qie", RECIPIENT], account: deployer.account, chain: deployer.chain });
  await createPublicClient({ transport: http(qie.url) }).waitForTransactionReceipt({ hash: registered });
  config = {
    network: "local",
    source: { chainId: 8453, rpcUrls: [base.url], escrow: d.escrow, usdc: d.usdc, confirmations: 1, fromBlock: 0n },
    destination: { chainId: 1990, rpcUrls: [qie.url], executor: d.executor, qusdc: d.qusdc, adapters: [d.sinkAdapter, d.revertingAdapter], fromBlock: 0n },
    policy: {
      marginBps: 10n, minMargin: 2_000n, rebalanceBatch: 25_000_000n, costSafetyBps: 15_000n, minAmount: 100_000n, maxAmount: 100_000_000n,
      gasDrop: 10n ** 16n, minClaimantGas: 10n ** 15n, maxClaimantGas: 10n ** 17n, minRefundTip: 2_000n, maxRefundTip: 50_000n, maxActionGas: 500_000n,
      windows: { lock: 600, fill: 300, claim: 1_500, settlementGap: 10_800 },
      quoteTtl: 120,
    },
  };
  store = new Store(sqliteFile(":memory:"));
  engine = newEngine();
  server = serve({ fetch: createApi(engine, config).fetch, port: 0 });
  await new Promise((r) => server.once("listening", r));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server?.close();
  base?.stop();
  qie?.stop();
});

describe("over HTTP, end to end", () => {
  it("quotes, locks, fills, lets the depositor settle, then redeems the lock", async () => {
    const c = client();
    const session = await signedSession(c);
    await c.submit(session.id);
    expect(store.get(session.id)!.status).toBe("locked");

    await engine.tick();
    expect(store.get(session.id)!.status).toBe("filled");

    const settled = await c.step(session.id);
    expect(settled.decision.action).toBe("reveal");
    expect((await c.step(session.id)).decision).toEqual({ action: "done", result: "settled" });

    const payoutBefore = await balanceOf(base, d.usdc, ACCOUNTS.filler.address);
    await engine.tick();
    const record = store.get(session.id)!;
    expect(record.status).toBe("redeemed");
    expect(record.redeemTx).not.toBeNull();
    expect((await balanceOf(base, d.usdc, ACCOUNTS.filler.address)) - payoutBefore).toBe(session.intent.source.amountIn);
    expect(await balanceOf(qie, d.qusdc, RECIPIENT)).toBe(session.intent.destination.amountOut);

    const status = await (await fetch(`${apiUrl}/v1/intents/${session.id}`)).json();
    expect(status.status).toBe("redeemed");

    // The ledger holds the real receipts: lock and redemption on Base, the fill on QIE, all successful.
    expect(record.spend!.map((s) => `${s.purpose}:${s.ok}`)).toEqual(["lock:true", "fill:true", "redeem:true"]);
    expect(record.quoted).toBeDefined();
    const books = fromJson<{ intents: { completed: number }; revenue: { fees: bigint }; costs: { total: bigint } }>(await (await fetch(`${apiUrl}/v1/economics`)).text());
    expect(books.intents.completed).toBeGreaterThanOrEqual(1);
    expect(books.revenue.fees).toBeGreaterThan(0n);
    expect(books.costs.total).toBeGreaterThan(0n);
  });

  it("pays a QIE ID without a gas drop: the fee carries no gas line, and no QIE is delivered", async () => {
    const c = client();
    const session = await signedSession(c, { kind: "pay", name: "bola.qie" });
    expect(session.intent.destination.gasDrop).toBe(0n);
    await c.submit(session.id);
    await engine.tick();
    const recipient = session.intent.action.recipient;
    const qieReader = createPublicClient({ transport: http(qie.url) });
    const nativeBefore = await qieReader.getBalance({ address: session.intent.destination.gasDropTo });
    expect((await c.step(session.id)).decision.action).toBe("reveal");
    expect((await c.step(session.id)).decision).toEqual({ action: "done", result: "settled" });
    expect(await balanceOf(qie, d.qusdc, recipient)).toBeGreaterThanOrEqual(session.intent.destination.amountOut);
    expect(await qieReader.getBalance({ address: session.intent.destination.gasDropTo })).toBe(nativeBefore);
  });

  it("itemizes its quote: the parts sum to the fee, priced from the market", async () => {
    const quote = await new HttpRelayer(apiUrl).quote({ srcChainId: 8453, depositor: ACCOUNTS.depositor.address, amountIn: 2_000_000n, action: { kind: "arrive", recipient: RECIPIENT } });
    const c = quote.costs!;
    expect(c.sourceGas + c.destinationGas + c.claimGas + c.gasDrop + c.rebalancing + c.margin).toBe(quote.amountIn - quote.amountOut);
    expect(c.gasDrop).toBeGreaterThan(0n);
    expect(quote.prices?.qieUsd).toBe(0.2);
  });

  it("completes an application action, carrying the call data through the API", async () => {
    const c = client();
    const before = await balanceOf(qie, d.qusdc, d.sink);
    const session = await signedSession(c, { kind: "action", adapter: d.sinkAdapter, data: "0x", gasLimit: 200_000n });
    await c.submit(session.id);
    await engine.tick();
    await c.step(session.id);
    await c.step(session.id);
    await engine.tick();
    expect(store.get(session.id)!.status).toBe("redeemed");
    expect((await balanceOf(qie, d.qusdc, d.sink)) - before).toBe(session.intent.destination.amountOut);
  });

  it("lets a browser on another origin call it (CORS)", async () => {
    const response = await fetch(`${apiUrl}/v1/config`, { headers: { origin: "https://landfall.example" } });
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("is idempotent: resubmitting the same signed intent returns the existing record", async () => {
    const c = client();
    const session = await signedSession(c);
    const post = () =>
      fetch(`${apiUrl}/v1/intents`, { method: "POST", body: toJson({ intent: session.intent, signature: session.signature, actionData: "0x" }) });
    const first = await (await post()).json();
    const second = await (await post()).json();
    expect(second.id).toBe(first.id);
    expect(second.lockTx).toBe(first.lockTx);
  });
});

describe("rejections", () => {
  async function post(body: unknown) {
    const response = await fetch(`${apiUrl}/v1/intents`, { method: "POST", body: toJson(body) });
    return { status: response.status, body: await response.json() };
  }

  it("refuses an intent promising more than it quoted", async () => {
    const session = await signedSession(client());
    const intent = { ...session.intent, destination: { ...session.intent.destination, amountOut: session.intent.source.amountIn } };
    const result = await post({ intent, signature: session.signature, actionData: "0x" });
    expect(result.status).toBe(422);
    expect(result.body.error).toMatch(/fee does not cover the costs/);
  });

  it("refuses a signature that does not authorize the intent", async () => {
    const session = await signedSession(client());
    const stranger = privateKeyToAccount(KEYS.stranger);
    const forged = await stranger.signMessage({ message: "not an authorization" });
    const result = await post({ intent: session.intent, signature: forged, actionData: "0x" });
    expect(result.status).toBe(422);
    expect(result.body.error).toMatch(/signature/);
  });

  it("refuses to quote an amount above its cap", async () => {
    const response = await fetch(`${apiUrl}/v1/quote`, {
      method: "POST",
      body: toJson({ srcChainId: 8453, depositor: ACCOUNTS.depositor.address, amountIn: 100_000_001n, action: { kind: "arrive", recipient: RECIPIENT } }),
    });
    expect(response.status).toBe(422);
  });
});

describe("keeper", () => {
  it("unwinds an intent the depositor never revealed: refunds the fill, then the lock with the tip", async () => {
    const c = client();
    const session = await signedSession(c, { kind: "arrive", recipient: RECIPIENT }, 3_000_000n);
    await c.submit(session.id);
    await engine.tick();
    expect(store.get(session.id)!.status).toBe("filled");

    await warp(Number(session.intent.timing.dstExpiry) - now() + 1);
    await engine.tick();
    await warp(Number(session.intent.timing.srcExpiry) - now() + 1);
    await engine.tick();

    const record = store.get(session.id)!;
    expect(record.status).toBe("expired");
    expect(record.refundTxs).toHaveLength(2);
    expect(record.spend!.map((s) => s.purpose)).toEqual(["lock", "fill", "fillRefund", "lockRefund"]);

    // Other open intents may unwind in the same ticks, so check this intent's own refund events.
    const qieReader = createPublicClient({ transport: http(qie.url) });
    const baseReader = createPublicClient({ transport: http(base.url) });
    const [fillRefund] = await qieReader.getContractEvents({ address: d.executor, abi: destinationExecutorAbi, eventName: "FillRefunded", args: { id: session.id }, fromBlock: 0n });
    expect(fillRefund!.args.filler).toBe(ACCOUNTS.filler.address);
    expect(fillRefund!.args.amountOut).toBe(session.intent.destination.amountOut);
    const [lockRefund] = await baseReader.getContractEvents({ address: d.escrow, abi: sourceEscrowAbi, eventName: "Refunded", args: { id: session.id }, fromBlock: 0n });
    expect(lockRefund!.args.refundTo).toBe(ACCOUNTS.depositor.address);
    expect(lockRefund!.args.amount).toBe(session.intent.source.amountIn - session.intent.source.maxRefundTip);
    expect(lockRefund!.args.tipTo).toBe(ACCOUNTS.operator.address);
    expect(lockRefund!.args.tip).toBe(session.intent.source.maxRefundTip);
  });

  it("resubmits a claim whose secret leaked in a reverted transaction, then redeems", async () => {
    const c = client();
    const session = await signedSession(c);
    await c.submit(session.id);
    await engine.tick();

    // The depositor's own claim is mined but reverts (too little gas), leaving the secret in public calldata.
    const qieReader = createPublicClient({ transport: http(qie.url) });
    const claimant = privateKeyToAccount(session.claimKey);
    const required = await qieReader.readContract({ address: d.executor, abi: destinationExecutorAbi, functionName: "requiredClaimGas", args: [session.intent] });
    const starved = await wallet(qie, claimant).sendTransaction({
      to: d.executor,
      data: encodeFunctionData({ abi: destinationExecutorAbi, functionName: "claim", args: [session.intent, session.secret] }),
      gas: required,
      account: claimant,
      chain: wallet(qie, claimant).chain,
    });
    expect((await qieReader.waitForTransactionReceipt({ hash: starved })).status).toBe("reverted");
    await qie.mine(3);

    await engine.tick();
    expect(events).toContain("claim.resubmitted");
    await engine.tick();
    expect(store.get(session.id)!.status).toBe("redeemed");
    const fill = await qieReader.readContract({ address: d.executor, abi: destinationExecutorAbi, functionName: "fills", args: [session.id] });
    expect(fill[0]).toBe(2);
  });

  it("redeems a settlement its reveal scanner never saw, by reconciling the fill on-chain", async () => {
    const c = client();
    const session = await signedSession(c);
    await c.submit(session.id);
    await engine.tick();
    expect((await c.step(session.id)).decision.action).toBe("reveal");
    expect((await c.step(session.id)).decision).toEqual({ action: "done", result: "settled" });

    // As if an endpoint behind the head had let the cursor skip the settlement block.
    const cursor = store.cursor("revealed", 0n);
    store.setCursor("revealed", (await createPublicClient({ transport: http(qie.url) }).getBlockNumber()) + 1n);
    await engine.tick();
    expect(store.get(session.id)!.status).toBe("redeemed");
    store.setCursor("revealed", cursor);
  });

  it("fills and refunds through an endpoint with QIE's gas quirks: intrinsic-only eth_fillTransaction, tight estimates, receipts without effectiveGasPrice", async () => {
    const proxy = await startProxy(qie.url);
    proxy.fillTransaction = "intrinsic";
    proxy.estimateScale = 0.85;
    proxy.legacyReceipts = true;
    try {
      // The trap is real: a plain viem write prepared through this endpoint gets only the intrinsic gas.
      const chain = defineChain({ id: 1990, name: "QIE", nativeCurrency: { name: "QIE", symbol: "QIE", decimals: 18 }, rpcUrls: { default: { http: [proxy.url] } } });
      const naive = createWalletClient({ account: privateKeyToAccount(KEYS.operator), chain, transport: http(proxy.url) });
      const data = encodeFunctionData({ abi: destinationExecutorAbi, functionName: "refund", args: [`0x${"11".repeat(32)}`] });
      expect((await naive.prepareTransactionRequest({ to: d.executor, data, type: "legacy" })).gas).toBeLessThan(30_000n);

      const quirky = new Engine({
        config: { ...config, destination: { ...config.destination, rpcUrls: [proxy.url] } },
        store,
        clients: connect({ ...config, destination: { ...config.destination, rpcUrls: [proxy.url] } }, { filler: KEYS.filler, operator: KEYS.operator }),
        market,
        log: (event) => events.push(event),
        now,
      });
      const c = client();
      const session = await signedSession(c);
      await c.submit(session.id);
      await quirky.tick();
      expect(store.get(session.id)!.status).toBe("filled");

      await warp(Number(session.intent.timing.dstExpiry) - now() + 1);
      await quirky.tick();
      const fill = await createPublicClient({ transport: http(qie.url) }).readContract({ address: d.executor, abi: destinationExecutorAbi, functionName: "fills", args: [session.id] });
      expect(fill[0]).toBe(3);
      expect(proxy.bodies.some((b) => b.includes("eth_fillTransaction"))).toBe(true);

      const reader = createPublicClient({ transport: http(qie.url) });
      for (const spend of store.get(session.id)!.spend!.filter((s) => s.chain === "destination")) {
        expect(spend.gasPrice).toBe((await reader.getTransaction({ hash: spend.tx })).gasPrice);
      }
    } finally {
      await proxy.close();
    }
  });

  it("repairs spends recorded without a gas price before reporting the books", async () => {
    const record = store.all().find((r) => r.spend?.some((s) => s.chain === "destination"))!;
    const original = record.spend!;
    store.update(record.id, { spend: original.map((s) => (s.chain === "destination" ? { ...s, gasPrice: null as unknown as bigint } : s)) }, record.updatedAt);
    await engine.economics();
    expect(store.get(record.id)!.spend).toEqual(original);
    expect(events).toContain("filler.gasPricesRepaired");
  });

  it("approves the executor itself when a fresh deployment has no allowance, then fills", async () => {
    const filler = wallet(qie, ACCOUNTS.filler);
    const reset = await filler.writeContract({ address: d.qusdc, abi: erc20Abi, functionName: "approve", args: [d.executor, 0n], account: filler.account, chain: filler.chain });
    await createPublicClient({ transport: http(qie.url) }).waitForTransactionReceipt({ hash: reset });
    const c = client();
    const session = await signedSession(c);
    await c.submit(session.id);
    await engine.tick();
    expect(events).toContain("filler.approved");
    expect(store.get(session.id)!.status).toBe("filled");
  });

  it("survives a restart: a fresh engine over the same store resumes open intents", async () => {
    const c = client();
    const session = await signedSession(c);
    await c.submit(session.id);
    expect(store.get(session.id)!.status).toBe("locked");

    const restarted = newEngine();
    await restarted.tick();
    expect(store.get(session.id)!.status).toBe("filled");
    const lock = await createPublicClient({ transport: http(base.url) }).readContract({ address: d.escrow, abi: sourceEscrowAbi, functionName: "locks", args: [session.id as Hex] });
    expect(lock[0]).toBe(1);
  });
});
