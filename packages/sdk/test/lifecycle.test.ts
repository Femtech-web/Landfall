import { destinationExecutorAbi, sourceEscrowAbi } from "@landfall/protocol";
import {
  type Address,
  type Hex,
  createPublicClient,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  http,
  toFunctionSelector,
  zeroAddress,
  zeroHash,
} from "viem";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { NetworkUnavailable } from "../src/chain.js";
import { DomainMismatch, LandfallClient, type StepResult } from "../src/client.js";
import { NameNotResolved } from "../src/names.js";
import { exportRecovery, importRecovery } from "../src/recovery.js";
import type { Quote, Relayer } from "../src/relayer.js";
import type { Session } from "../src/session.js";
import { MemoryStore, type SessionStore, WebStorageStore } from "../src/store.js";
import {
  ACCOUNTS,
  type Deployment,
  type LocalChain,
  type RpcProxy,
  deployLandfall,
  mockMetadataAbi,
  startChain,
  startProxy,
  wallet,
} from "@landfall/testkit";
import { TestFiller } from "./harness/test-filler.js";

let base: LocalChain;
let qie: LocalChain;
let d: Deployment;
let baseProxy: RpcProxy;
let qieA: RpcProxy;
let qieB: RpcProxy;
let filler: TestFiller;
let offset = 0;

const RECIPIENT = "0x00000000000000000000000000000000000b01a0" as Address;
const HIJACKER = "0x000000000000000000000000000000000000dead" as Address;
const FALLBACK = ACCOUNTS.depositor.address;
const now = () => Math.floor(Date.now() / 1000) + offset;

async function warp(seconds: number) {
  await base.warp(seconds);
  await qie.warp(seconds);
  offset += seconds;
}

function client(store: SessionStore, relayer: Relayer = filler): LandfallClient {
  return new LandfallClient({
    endpoints: {
      source: { chainId: base.chainId, rpcUrls: [baseProxy.url], escrow: d.escrow },
      qie: { chainId: qie.chainId, rpcUrls: [qieA.url, qieB.url], executor: d.executor },
    },
    usdcDomain: { name: "USD Coin", version: "2", chainId: base.chainId, verifyingContract: d.usdc },
    qusdc: d.qusdc,
    qieIds: { free: d.freeIds, paid: d.paidIds },
    relayer,
    store,
    clock: now,
  });
}

/** A relayer that passes the honest filler's quote through `tamper` before the client sees it. */
const tampering = (tamper: (q: Quote) => Quote): Relayer => ({
  quote: async (request) => tamper(await filler.quote(request)),
  submit: (intent, signature, data) => filler.submit(intent, signature, data),
});
const itemized = (q: Quote): Quote => {
  const fee = q.amountIn - q.amountOut;
  return { ...q, costs: { sourceGas: fee / 4n, destinationGas: fee / 4n, claimGas: 0n, gasDrop: 0n, rebalancing: fee / 4n, margin: fee - (3n * fee) / 4n } };
};

async function signed(c: LandfallClient, request: Parameters<LandfallClient["prepare"]>[0]): Promise<Session> {
  const session = await c.prepare(request);
  const depositor = wallet(base, ACCOUNTS.depositor);
  const signature = await depositor.signTypedData({ ...c.authorization(session), account: depositor.account });
  return c.attachSignature(session.id, signature);
}

async function run(c: LandfallClient, id: Hex, steps = 8): Promise<StepResult> {
  let result = await c.step(id);
  for (let i = 1; i < steps && result.decision.action !== "done"; i++) {
    if (["halt", "awaitRefund", "refund"].includes(result.decision.action)) break;
    result = await c.step(id);
  }
  return result;
}

const arrive = (amountIn = 2_000_000n) => ({
  depositor: ACCOUNTS.depositor.address,
  amountIn,
  action: { kind: "arrive" as const, recipient: RECIPIENT },
  fallbackRecipient: FALLBACK,
  acceptFallback: false,
});

async function balance(chain: LocalChain, token: Address, owner: Address): Promise<bigint> {
  return createPublicClient({ transport: http(chain.url) }).readContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [owner],
  });
}

/** Every request that carried the secret, across all endpoints and the relayer. */
function exposures(secret: Hex): string[] {
  const needle = secret.slice(2).toLowerCase();
  return [...baseProxy.bodies, ...qieA.bodies, ...qieB.bodies, ...filler.received].filter((b) => b.toLowerCase().includes(needle));
}

function setMode(mode: RpcProxy["mode"]) {
  qieA.mode = mode;
  qieB.mode = mode;
}

beforeAll(async () => {
  base = await startChain(8453);
  qie = await startChain(1990);
  d = await deployLandfall(base, qie);
  baseProxy = await startProxy(base.url);
  qieA = await startProxy(qie.url);
  qieB = await startProxy(qie.url);
  filler = new TestFiller(base, qie, d, now);

  const deployer = wallet(qie, ACCOUNTS.deployer);
  const reader = createPublicClient({ transport: http(qie.url) });
  for (const name of ["bola.qie", "tunde.qie"]) {
    const hash = await deployer.writeContract({
      address: d.freeIds,
      abi: mockMetadataAbi,
      functionName: "set",
      args: [name, RECIPIENT],
      account: deployer.account,
      chain: deployer.chain,
    });
    await reader.waitForTransactionReceipt({ hash });
  }
});

afterAll(async () => {
  await Promise.all([baseProxy?.close(), qieA?.close(), qieB?.close()]);
  base?.stop();
  qie?.stop();
});

describe("happy paths", () => {
  it("Arrive: one signature to settlement, and the secret leaves only inside the claim transaction", async () => {
    filler.autoFill = true;
    const c = client(new MemoryStore());
    const before = await balance(qie, d.qusdc, RECIPIENT);
    const session = await signed(c, arrive());

    const result = await run(c, session.id);

    expect(result.decision).toEqual({ action: "done", result: "settled" });
    expect(result.session.outcome).toBe("executed");
    expect((await balance(qie, d.qusdc, RECIPIENT)) - before).toBe(session.intent.destination.amountOut);
    const leaks = exposures(session.secret);
    expect(leaks.length).toBeGreaterThan(0);
    expect(leaks.every((body) => body.includes("eth_sendRawTransaction"))).toBe(true);
    expect(await filler.redeem()).toBe(1);
  });

  it("Pay: binds the address the QIE ID resolves to and pays it", async () => {
    const c = client(new MemoryStore());
    const session = await signed(c, { ...arrive(), action: { kind: "pay", name: "Bola.qie " } });
    expect(session.intent.action.name).toBe("bola.qie");
    expect(session.intent.action.recipient).toBe(getAddress(RECIPIENT));

    const result = await run(c, session.id);
    expect(result.session.outcome).toBe("executed");
    await filler.redeem();
  });

  it("Action: completes an application action with the depositor's external funds", async () => {
    const c = client(new MemoryStore());
    const before = await balance(qie, d.qusdc, d.sink);
    const session = await signed(c, {
      ...arrive(),
      action: { kind: "action", adapter: d.sinkAdapter, data: "0x", gasLimit: 200_000n },
    });
    const result = await run(c, session.id);
    expect(result.session.outcome).toBe("executed");
    expect((await balance(qie, d.qusdc, d.sink)) - before).toBe(session.intent.destination.amountOut);
    await filler.redeem();
  });
});

describe("browser lifecycle", () => {
  it("refresh or closure after signing: a new client over the same storage resumes and settles", async () => {
    const storage = new Map<string, string>();
    const webStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
      key: (i: number) => [...storage.keys()][i] ?? null,
      get length() {
        return storage.size;
      },
    };
    const first = client(new WebStorageStore(webStorage));
    const session = await signed(first, arrive());

    const reopened = client(new WebStorageStore(webStorage));
    const result = await run(reopened, session.id);
    expect(result.decision).toEqual({ action: "done", result: "settled" });
    await filler.redeem();
  });

  it("closure before submission: the authorization expires and nothing moves", async () => {
    const store = new MemoryStore();
    const session = await signed(client(store), arrive());
    const balanceBefore = await balance(base, d.usdc, ACCOUNTS.depositor.address);

    await warp(601);
    const result = await client(store).step(session.id);
    expect(result.decision).toEqual({ action: "done", result: "expired" });
    expect(await balance(base, d.usdc, ACCOUNTS.depositor.address)).toBe(balanceBefore);
  });

  it("device change: a verified recovery file finishes the intent on another device", async () => {
    const phone = client(new MemoryStore());
    const session = await signed(phone, arrive());
    await phone.submit(session.id);
    const file = exportRecovery(await phone.load(session.id));

    const laptopStore = new MemoryStore();
    await laptopStore.put(importRecovery(file));
    const result = await run(client(laptopStore), session.id);
    expect(result.decision).toEqual({ action: "done", result: "settled" });
    await filler.redeem();
  });

  it("lost local state: the lock is found by address and anyone refunds it after expiry", async () => {
    filler.autoFill = false;
    const store = new MemoryStore();
    const c = client(store);
    const session = await signed(c, arrive(3_000_000n));
    await c.submit(session.id);
    await store.remove(session.id);
    const before = await balance(base, d.usdc, ACCOUNTS.depositor.address);

    const fresh = client(new MemoryStore());
    const locks = await fresh.chains.locksOf(ACCOUNTS.depositor.address);
    const lock = locks.find((l) => l.id === session.id)!;
    expect(lock.status).toBe("locked");

    await warp(Number(lock.expiry) - now() + 1);
    const stranger = wallet(base, ACCOUNTS.stranger);
    const hash = await stranger.sendTransaction({
      to: d.escrow,
      data: encodeFunctionData({ abi: sourceEscrowAbi, functionName: "refund", args: [lock.id] }),
      account: stranger.account,
      chain: stranger.chain,
    });
    await createPublicClient({ transport: http(base.url) }).waitForTransactionReceipt({ hash });

    const tip = session.intent.source.maxRefundTip;
    expect((await balance(base, d.usdc, ACCOUNTS.depositor.address)) - before).toBe(3_000_000n - tip);
    filler.autoFill = true;
  });
});

describe("network failures and hostile endpoints", () => {
  it("interrupted connection: nothing is revealed while a QIE endpoint is unreachable", async () => {
    const c = client(new MemoryStore());
    const session = await signed(c, arrive());
    await c.submit(session.id);

    qieA.mode = "down";
    const blocked = await c.step(session.id);
    expect(blocked.decision.action).toBe("wait");
    expect(exposures(session.secret)).toHaveLength(0);

    qieA.mode = "pass";
    expect((await run(c, session.id)).decision).toEqual({ action: "done", result: "settled" });
    await filler.redeem();
  });

  it("unreachable endpoint during QIE ID lookup: reported as unavailable, never as an unknown name", async () => {
    const c = client(new MemoryStore());
    qieA.mode = "down";
    await expect(c.prepare({ ...arrive(), action: { kind: "pay", name: "bola.qie" } })).rejects.toThrow(NetworkUnavailable);
    qieA.mode = "pass";
    await expect(c.prepare({ ...arrive(), action: { kind: "pay", name: "nobody.qie" } })).rejects.toThrow(NameNotResolved);
  });

  it("interrupted claim: a swallowed broadcast is remembered and retried until it settles", async () => {
    const c = client(new MemoryStore());
    const session = await signed(c, arrive());
    await c.submit(session.id);

    setMode("blackhole");
    const first = await c.step(session.id);
    expect(first.decision.action).toBe("reveal");
    expect(first.session.status).toBe("revealing");
    const second = await c.step(session.id);
    expect(second.decision.action).toBe("retryClaim");

    setMode("pass");
    const result = await run(c, session.id);
    expect(result.decision).toEqual({ action: "done", result: "settled" });
    expect(new Set(result.session.revealAttempts.map((a) => a.txHash)).size).toBe(1);
    await filler.redeem();
  });

  it("malicious endpoint: a fabricated fill the other endpoint does not confirm is never revealed against", async () => {
    filler.autoFill = false;
    const c = client(new MemoryStore());
    const session = await signed(c, arrive());
    await c.submit(session.id);

    const i = session.intent;
    qieA.mode = "lie";
    qieA.lie = {
      to: d.executor,
      selector: toFunctionSelector("fills(bytes32)"),
      result: encodeAbiParameters(
        [{ type: "uint8" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes32" }],
        [1, i.route.filler, i.destination.amountOut, i.destination.gasDrop, i.timing.dstExpiry, i.hashlock],
      ),
    };
    for (let i = 0; i < 3; i++) {
      const result = await c.step(session.id);
      expect(result.decision.action).toBe("wait");
    }
    expect(exposures(session.secret)).toHaveLength(0);
    qieA.mode = "pass";
    qieA.lie = null;
    filler.autoFill = true;
  });

  it("malicious endpoint: a fill with terms other than the intent's halts the client and the secret stays private", async () => {
    filler.autoFill = false;
    const c = client(new MemoryStore());
    const session = await signed(c, arrive());
    await c.submit(session.id);

    const i = session.intent;
    qieA.mode = "lie";
    qieA.lie = {
      to: d.executor,
      selector: toFunctionSelector("fills(bytes32)"),
      result: encodeAbiParameters(
        [{ type: "uint8" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes32" }],
        [1, i.route.filler, i.destination.amountOut - 1n, i.destination.gasDrop, i.timing.dstExpiry, i.hashlock],
      ),
    };
    expect((await c.step(session.id)).decision.action).toBe("halt");
    expect(exposures(session.secret)).toHaveLength(0);
    qieA.mode = "pass";
    qieA.lie = null;
    filler.autoFill = true;
  });

  it("lagging endpoint: a fill only one endpoint has seen yet means wait, then reveal once both agree", async () => {
    filler.autoFill = false;
    const c = client(new MemoryStore());
    const session = await signed(c, arrive());
    await c.submit(session.id);
    await filler.fill(session.intent);

    // Endpoint B is a block behind: it still reports no fill.
    qieB.mode = "lie";
    qieB.lie = { to: d.executor, selector: toFunctionSelector("fills(bytes32)"), result: encodeAbiParameters([{ type: "uint8" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes32" }], [0, zeroAddress, 0n, 0n, 0n, zeroHash]) };
    const lagging = await c.step(session.id);
    expect(lagging.decision.action).toBe("wait");
    expect(exposures(session.secret)).toHaveLength(0);

    qieB.mode = "pass";
    qieB.lie = null;
    expect((await run(c, session.id)).decision).toEqual({ action: "done", result: "settled" });
    await filler.redeem();
    filler.autoFill = true;
  });

  it("declined fallback: a name repointed after signing is never paid; both legs unwind", async () => {
    filler.autoFill = false;
    const c = client(new MemoryStore());
    const session = await signed(c, { ...arrive(), action: { kind: "pay", name: "tunde.qie" } });
    await c.submit(session.id);

    const deployer = wallet(qie, ACCOUNTS.deployer);
    const reader = createPublicClient({ transport: http(qie.url) });
    await reader.waitForTransactionReceipt({
      hash: await deployer.writeContract({
        address: d.freeIds,
        abi: mockMetadataAbi,
        functionName: "set",
        args: ["tunde.qie", HIJACKER],
        account: deployer.account,
        chain: deployer.chain,
      }),
    });
    await filler.fill(session.intent);

    const declined = await c.step(session.id);
    expect(declined.decision.action).toBe("awaitRefund");
    expect(exposures(session.secret)).toHaveLength(0);

    await warp(Number(session.intent.timing.dstExpiry) - now() + 1);
    await filler.refundFill(session.intent);
    await warp(Number(session.intent.timing.srcExpiry) - now() + 1);
    const refundable = await c.step(session.id);
    expect(refundable.decision.action).toBe("refund");

    const before = await balance(base, d.usdc, ACCOUNTS.depositor.address);
    const stranger = wallet(base, ACCOUNTS.stranger);
    const hash = await stranger.sendTransaction({ ...c.refundTransaction(session), account: stranger.account, chain: stranger.chain });
    await createPublicClient({ transport: http(base.url) }).waitForTransactionReceipt({ hash });
    expect((await c.step(session.id)).decision).toEqual({ action: "done", result: "refunded" });
    expect((await balance(base, d.usdc, ACCOUNTS.depositor.address)) - before).toBe(
      session.intent.source.amountIn - session.intent.source.maxRefundTip,
    );
    expect(await balance(qie, d.qusdc, HIJACKER)).toBe(0n);
    filler.autoFill = true;
  });

  it("offline until too late: a fill first seen inside the reveal margin is never revealed", async () => {
    const c = client(new MemoryStore());
    const session = await signed(c, arrive());
    await c.submit(session.id);

    await warp(Number(session.intent.timing.dstExpiry) - now() - 200);
    const late = await c.step(session.id);
    expect(late.decision.action).toBe("awaitRefund");
    expect(exposures(session.secret)).toHaveLength(0);
  });
});

describe("quote checks: the client signs only a fee it can account for", () => {
  it("rejects a gas drop it did not ask for, and keeps the itemized fee it accepts", async () => {
    const pay = { ...arrive(), action: { kind: "pay" as const, name: "bola.qie" } };
    const sneaky = client(new MemoryStore(), tampering((q) => ({ ...q, gasDrop: 10n ** 16n })));
    await expect(sneaky.prepare(pay)).rejects.toThrow(/gas drop that was not requested/);
    const honest = await client(new MemoryStore(), tampering(itemized)).prepare(pay);
    expect(honest.intent.destination.gasDrop).toBe(0n);
    expect(honest.costs?.margin).toBeGreaterThan(0n);
  });

  it("delivers an Arrive's gas to its recipient, who acts on QIE next, not back to the sender", async () => {
    const toOther = await client(new MemoryStore()).prepare(arrive());
    expect(toOther.intent.destination.gasDropTo).toBe(RECIPIENT);
    const pay = await client(new MemoryStore()).prepare({ ...arrive(), action: { kind: "pay" as const, name: "bola.qie" }, gasDrop: true });
    expect(pay.intent.destination.gasDropTo).toBe(FALLBACK);
    const chosen = await client(new MemoryStore()).prepare({ ...arrive(), gasDropTo: FALLBACK });
    expect(chosen.intent.destination.gasDropTo).toBe(FALLBACK);
  });

  it("refuses an expired quote before anything is generated or signed", async () => {
    const stale = client(new MemoryStore(), tampering((q) => ({ ...q, expiresAt: now() - 1 })));
    await expect(stale.prepare(arrive())).rejects.toThrow(/quote expired/);
  });

  it("rejects an itemized fee whose parts do not add up to what would be signed", async () => {
    const lying = client(new MemoryStore(), tampering((q) => ({ ...itemized(q), amountOut: q.amountOut - 1n })));
    await expect(lying.prepare(arrive())).rejects.toThrow(/do not add up/);
  });

  it("caps the fee at the larger of 1% and a flat 0.05 USDC: small intents may carry their network costs", async () => {
    const at = (fee: bigint) => client(new MemoryStore(), tampering((q) => ({ ...q, amountOut: q.amountIn - fee })));
    await expect(at(40_000n).prepare(arrive(1_000_000n))).resolves.toBeDefined();
    await expect(at(60_000n).prepare(arrive(1_000_000n))).rejects.toThrow(/client's limit/);
    await expect(at(150_000n).prepare(arrive(20_000_000n))).resolves.toBeDefined();
    await expect(at(250_000n).prepare(arrive(20_000_000n))).rejects.toThrow(/client's limit/);
  });
});

describe("configuration safety", () => {
  it("refuses to prepare when the configured USDC domain does not match the token (the Base Sepolia \"USDC\" trap)", async () => {
    const c = new LandfallClient({
      endpoints: {
        source: { chainId: base.chainId, rpcUrls: [baseProxy.url], escrow: d.escrow },
        qie: { chainId: qie.chainId, rpcUrls: [qieA.url, qieB.url], executor: d.executor },
      },
      usdcDomain: { name: "USDC", version: "2", chainId: base.chainId, verifyingContract: d.usdc },
      qusdc: d.qusdc,
      qieIds: { free: d.freeIds, paid: d.paidIds },
      relayer: filler,
      store: new MemoryStore(),
      clock: now,
    });
    await expect(c.prepare(arrive())).rejects.toThrow(DomainMismatch);
  });
});

describe("contract reads used by the client", () => {
  it("reports exactly the fill the executor recorded", async () => {
    const c = client(new MemoryStore());
    const session = await signed(c, arrive());
    await c.submit(session.id);
    const read = await c.chains.destination(session.intent);
    expect(read).toEqual({ status: "filled", consistent: true, respondents: 2 });
    const onchain = await createPublicClient({ transport: http(qie.url) }).readContract({
      address: d.executor,
      abi: destinationExecutorAbi,
      functionName: "fills",
      args: [session.id],
    });
    expect(onchain[0]).toBe(1);
  });
});
