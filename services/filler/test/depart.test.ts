import type { AddressInfo } from "node:net";

import { serve } from "@hono/node-server";
import { HttpRelayer, LandfallClient, MemoryStore } from "@landfall/sdk";
import { ACCOUNTS, KEYS, type LocalChain, type RpcProxy, deployDepart, startChain, startProxy, wallet } from "@landfall/testkit";
import { type Address, createPublicClient, erc20Abi, http } from "viem";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../src/api.js";
import { connect } from "../src/chains.js";
import { DEPART_POLICIES, type NetworkConfig } from "../src/config.js";
import { summarize } from "../src/economics.js";
import { Engine } from "../src/engine.js";
import { FixedMarket } from "../src/market.js";
import { sqliteFile } from "../src/node.js";
import { Store } from "../src/store.js";

let qie: LocalChain;
let quirkyQie: RpcProxy;
let baseEndpoint: RpcProxy;
let base: LocalChain;
let d: Awaited<ReturnType<typeof deployDepart>>;
let store: Store;
let engine: Engine;
let server: ReturnType<typeof serve>;
let apiUrl: string;

const RECIPIENT = "0x00000000000000000000000000000000000c0ffe" as Address;
const L1_FEE = 1_234_567_890n;
const market = new FixedMarket({
  ethUsd: 2_000,
  qieUsd: 0.2,
  baseGasPrice: 10_000_000n,
  baseL1Fee: { lock: 10_000_000_000n, redeem: 1_000_000_000n },
  qieGasPrice: 1_000_000_000n,
  ethereumGasPrice: 50_000_000n,
});

function client(): LandfallClient {
  return new LandfallClient({
    direction: "depart",
    endpoints: {
      source: { chainId: qie.chainId, rpcUrls: [qie.url], escrow: d.escrow },
      qie: { chainId: base.chainId, rpcUrls: [base.url], executor: d.executor },
    },
    usdcDomain: { name: "QUSDC", version: "2", chainId: qie.chainId, verifyingContract: d.qusdc },
    qusdc: d.usdc,
    qieIds: { free: d.executor, paid: d.executor },
    relayer: new HttpRelayer(apiUrl),
    store: new MemoryStore(),
  });
}

const balanceOf = (chain: LocalChain, token: Address, owner: Address) =>
  createPublicClient({ transport: http(chain.url) }).readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });

beforeAll(async () => {
  [qie, base] = await Promise.all([startChain(1990), startChain(8453)]);
  d = await deployDepart(qie, base);
  // The filler reaches QIE, now its source chain, through an endpoint with QIE's gas quirks.
  quirkyQie = await startProxy(qie.url);
  quirkyQie.fillTransaction = "intrinsic";
  quirkyQie.estimateScale = 0.85;
  quirkyQie.legacyReceipts = true;
  // Records the filler's reads of Base, where whole blocks are expensive, and reports an L1 data fee as Base does.
  baseEndpoint = await startProxy(base.url);
  baseEndpoint.l1Fee = L1_FEE;
  const source = { chainId: 1990, rpcUrls: [quirkyQie.url], escrow: d.escrow, usdc: d.qusdc, confirmations: 1, fromBlock: 0n };
  const config: NetworkConfig = {
    network: "local",
    direction: "depart",
    source,
    sources: [source],
    destination: { chainId: 8453, rpcUrls: [baseEndpoint.url], executor: d.executor, qusdc: d.usdc, adapters: [], fromBlock: 0n },
    // Local chains charge about 2 gwei, against Base's 0.006, so the claim grant's ceiling is raised for them.
    policy: { ...DEPART_POLICIES.testnet, maxAmount: 100_000_000n, maxClaimantGas: 10n ** 17n, windows: { lock: 600, fill: 300, claim: 1_500, settlementGap: 10_800 } },
  };
  store = new Store(sqliteFile(":memory:"));
  engine = new Engine({ config, store, clients: connect(config, { filler: KEYS.filler, operator: KEYS.operator }), market, log: () => undefined });
  server = serve({ fetch: createApi(engine, config).fetch, port: 0 });
  await new Promise((r) => server.once("listening", r));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server?.close();
  await quirkyQie?.close();
  await baseEndpoint?.close();
  qie?.stop();
  base?.stop();
});

describe("leaving QIE: QUSDC on QIE becomes USDC on Base", () => {
  it("refuses an intent whose QUSDC is not locked yet", async () => {
    const c = client();
    const session = await c.prepare({ depositor: ACCOUNTS.depositor.address, amountIn: 2_000_000n, action: { kind: "arrive", recipient: RECIPIENT }, fallbackRecipient: ACCOUNTS.depositor.address, acceptFallback: false });
    await expect(c.confirmLock(session.id)).rejects.toThrow(/not on QIE yet/);
    await expect(new HttpRelayer(apiUrl).submit(session.intent, "0x", "0x")).rejects.toThrow(/lock the QUSDC on QIE first/);
  });

  it("runs end to end: the depositor locks on QIE, the filler fills on Base, the browser claims, the filler redeems", async () => {
    const c = client();
    const session = await c.prepare({ depositor: ACCOUNTS.depositor.address, amountIn: 2_000_000n, action: { kind: "arrive", recipient: RECIPIENT }, fallbackRecipient: ACCOUNTS.depositor.address, acceptFallback: false });
    expect(session.intent.route.srcChainId).toBe(1990n);
    expect(session.intent.destination.gasDropTo).toBe(RECIPIENT);
    expect(session.costs!.rebalancing).toBe(0n);

    // The depositor's own two transactions on QIE.
    const depositor = wallet(qie, ACCOUNTS.depositor);
    const reader = createPublicClient({ transport: http(qie.url) });
    for (const call of c.lockCalls(session)) {
      const hash = await depositor.sendTransaction({ to: call.to, data: call.data, account: depositor.account, chain: depositor.chain });
      await reader.waitForTransactionReceipt({ hash });
    }
    await c.confirmLock(session.id);
    await c.submit(session.id);
    expect(store.get(session.id)!.status).toBe("locked");

    await engine.tick();
    expect(store.get(session.id)!.status).toBe("filled");
    expect((await c.step(session.id)).decision.action).toBe("reveal");
    expect((await c.step(session.id)).decision).toEqual({ action: "done", result: "settled" });
    expect(await balanceOf(base, d.usdc, RECIPIENT)).toBe(session.intent.destination.amountOut);
    expect(await createPublicClient({ transport: http(base.url) }).getBalance({ address: RECIPIENT })).toBe(session.intent.destination.gasDrop);

    const before = await balanceOf(qie, d.qusdc, ACCOUNTS.filler.address);
    await engine.tick();
    expect(store.get(session.id)!.status).toBe("redeemed");
    expect((await balanceOf(qie, d.qusdc, ACCOUNTS.filler.address)) - before).toBe(2_000_000n);

    // No claim leaked, so the keeper never read a whole Base block looking for one.
    const fullBlockReads = baseEndpoint.bodies.filter((b) => {
      const p = JSON.parse(b);
      return [p].flat().some((r: { method: string; params?: unknown[] }) => r.method === "eth_getBlockByNumber" && r.params?.[1] === true);
    });
    expect(fullBlockReads).toHaveLength(0);

    // Mainnet books value each receipt at what it cost, Base's L1 data fee included.
    const fill = store.get(session.id)!.spend!.find((s) => s.purpose === "fill")!;
    expect(fill.l1Fee).toBe(L1_FEE);
    const books = summarize(store.all(), "mainnet", await market.read(), "depart");
    expect(books.valuation).toBe("actual");
    expect(books.costs.destinationGas).toBeGreaterThan(0n);
  });
});
