import {
  type Intent,
  type UsdcDomain,
  destinationExecutorAbi,
  intentId,
  receiveAuthorization,
  sourceEscrowAbi,
} from "@landfall/protocol";
import type { Quote, QuoteRequest } from "@landfall/sdk";
import { type Address, type Hex, type PublicClient, decodeFunctionData, encodeFunctionData, erc20Abi, maxUint256, toFunctionSelector } from "viem";

import type { Clients, SourceClients } from "./chains.js";
import { type EconomicsSummary, summarize } from "./economics.js";
import { type NetworkConfig, type SourceConfig, pricedChainId, sourceOf } from "./config.js";
import type { Market, MarketSource } from "./market.js";
import { Rejected, quote, validateIntent } from "./policy.js";
import { type PriceInput, type Priced, price } from "./pricing.js";
import type { IntentRecord, Spend, Store } from "./store.js";

const SOURCE = { none: 0, locked: 1, claimed: 2, refunded: 3 } as const;
const DESTINATION = { none: 0, filled: 1, settled: 2, expired: 3 } as const;
const KIND_NAME: Record<number, PriceInput["kind"]> = { 0: "arrive", 1: "pay", 2: "action" };
const CLAIM_SELECTOR = toFunctionSelector("claim((uint256,(uint256,address,uint256,address,address,address),(address,address,uint256,address,uint256),(address,uint256,uint256,address,uint256,address,address),(uint8,address,string,address,bytes32,uint256),(uint256,uint256,uint256,uint256,uint256),bytes32,bytes32),bytes32)");
const CLAIM_GAS_OVERHEAD = 250_000n;
const LOG_CHUNK = 2_000n;
const SCAN_BLOCKS_PER_TICK = 200n;
/**
 * QIE's eth_estimateGas leaves about 2% headroom, and a fill's cost moves with state (a new claimant account, a first
 * balance) between estimate and inclusion: a fill estimated at 211,888 ran out of gas on testnet at exactly that limit.
 */
const withHeadroom = (estimate: bigint) => (estimate * 13n) / 10n;

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Scanners stop this far behind the head, so endpoints a block or two apart cannot make the cursor skip a block. */
const HEAD_LAG = 3n;

export type Logger = (event: string, data?: Record<string, unknown>) => void;

export interface EngineOptions {
  config: NetworkConfig;
  store: Store;
  clients: Clients;
  /** Live mainnet prices and gas, which every quote's fee is computed from. */
  market: MarketSource;
  log: Logger;
  now?: () => number;
  /** How long health waits for one chain's reads before reporting it unreachable. Default 4 s. */
  chainTimeoutMs?: number;
  /** The deployed build, reported by health so a deployment can be confirmed from outside. */
  build?: string;
}

/**
 * The filler's three roles behind one tick:
 *   relayer   accept a signed intent the policy would have quoted and submit its Base lock
 *   filler    escrow QUSDC on QIE for confirmed locks, funding the depositor's claim key
 *   keeper    redeem locks whose secret became public, refund expired fills and locks, and resubmit any claim whose
 *             secret leaked in a reverted transaction (settlement-guarantees G4, G5.3)
 * Every action re-reads chain state first, so ticks are idempotent and a restart resumes safely.
 */
export class Engine {
  readonly accounts: { filler: Address; fillerPayout: Address; operator: Address };
  private readonly now: () => number;
  /** Serializes everything that writes to a chain: the HTTP intake and the worker tick share the same keys and nonces. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: EngineOptions) {
    this.accounts = {
      filler: o.clients.destination.filler.account.address,
      fillerPayout: o.clients.destination.filler.account.address,
      operator: o.clients.source.operator.account.address,
    };
    this.now = o.now ?? (() => Math.floor(Date.now() / 1000));
  }

  async quote(request: QuoteRequest): Promise<Quote> {
    if (!sourceOf(this.o.config, request.srcChainId)) throw new Rejected("unsupported source chain");
    const action = request.action;
    const input = {
      kind: action.kind,
      amountIn: request.amountIn,
      actionGas: action.kind === "action" ? action.gasLimit : 0n,
      gasDrop: request.gasDrop ?? action.kind === "arrive",
      srcChainId: pricedChainId(request.srcChainId),
      direction: this.o.config.direction ?? "arrive",
    };
    const [market, priced, inventory] = await this.priced(input);
    return quote(this.o.config, this.accounts, request, inventory, this.now(), priced, market);
  }

  /** Validate, verify the depositor's signature, persist, and submit the lock on its source chain. */
  async accept(intent: Intent, signature: Hex, actionData: Hex): Promise<IntentRecord> {
    const { config, store } = this.o;
    if (!sourceOf(config, intent.route.srcChainId)) throw new Rejected("intent is for a different source escrow");
    const [market, priced] = await this.priced({
      kind: KIND_NAME[intent.action.kind] ?? "arrive",
      amountIn: intent.source.amountIn,
      actionGas: intent.action.gasLimit,
      gasDrop: intent.destination.gasDrop > 0n,
      srcChainId: pricedChainId(intent.route.srcChainId),
      direction: config.direction ?? "arrive",
    });
    validateIntent(config, this.accounts, intent, actionData, this.now(), priced);
    const id = intentId(intent);
    const existing = store.get(id);
    if (existing) return existing;

    if (config.direction === "depart") {
      // Leaving QIE, the depositor locks the QUSDC themselves; the lock on chain is their authorization.
      const source = this.src(intent.route.srcChainId);
      const lock = await source.clients.public.readContract({ address: source.config.escrow, abi: sourceEscrowAbi, functionName: "locks", args: [id] });
      if (lock[0] !== SOURCE.locked) throw new Rejected("lock the QUSDC on QIE first, then submit");
    } else {
      const usdcDomain = await this.usdcDomain(intent.route.srcChainId);
      const valid = await this.src(intent.route.srcChainId).clients.public.verifyTypedData({
        address: intent.source.depositor,
        ...receiveAuthorization(intent, usdcDomain),
        signature,
      });
      if (!valid) throw new Rejected("signature does not authorize this intent");
    }

    const now = this.now();
    store.insert({
      id, intent, signature, actionData, status: "received", lockTx: null, fillTx: null, settleTx: null, redeemTx: null,
      refundTxs: [], secret: null, error: null, createdAt: now, updatedAt: now,
      quoted: priced.costs, pricesAt: (({ at: _at, degraded: _degraded, ...reading }) => reading)(market), spend: [],
    });
    this.o.log("intent.accepted", { id, kind: intent.action.kind, amountIn: intent.source.amountIn });
    return this.exclusive(() => this.lock(store.get(id)!));
  }

  async tick(): Promise<void> {
    await this.exclusive(async () => {
      for (const task of [this.lockPending, this.fillPending, this.redeemRevealed, this.refundExpired, this.resubmitLeaked]) {
        try {
          await task.call(this);
        } catch (error) {
          this.o.log("tick.error", { task: task.name, error: (error as Error).message.split("\n")[0] });
        }
      }
    });
  }

  /** Live costs for an intent: mainnet market data, the destination chain's gas price for the claim grant, inventory. */
  private async priced(input: PriceInput): Promise<[Market, Priced, bigint]> {
    const [market, gasPrice, inventory] = await Promise.all([
      this.o.market.read(),
      this.o.clients.destination.public.getGasPrice(),
      this.availableInventory(),
    ]);
    return [market, price(this.o.config.policy, market, gasPrice, input), inventory];
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async lock(record: IntentRecord): Promise<IntentRecord> {
    const { store } = this.o;
    record = store.get(record.id)!;
    if (record.status !== "received") return record;
    if ((await this.sourceStatus(record)) !== SOURCE.none) return store.update(record.id, { status: "locked" }, this.now());
    // A departing intent is locked by its depositor, never by the filler.
    if (this.o.config.direction === "depart") return record;
    const source = this.src(record.intent.route.srcChainId);
    try {
      const hash = await source.clients.operator.writeContract({
        address: source.config.escrow,
        abi: sourceEscrowAbi,
        functionName: "lock",
        args: [record.intent, record.signature],
      });
      await this.confirm(record.id, "lock", hash, 0n, source.config.confirmations);
      this.o.log("intent.locked", { id: record.id, tx: hash });
      return store.update(record.id, { status: "locked", lockTx: hash }, this.now());
    } catch (error) {
      const message = (error as Error).message.split("\n")[0]!;
      this.o.log("intent.lockFailed", { id: record.id, error: message });
      if (this.now() >= Number(record.intent.timing.lockDeadline)) {
        return store.update(record.id, { status: "rejected", error: message }, this.now());
      }
      return store.update(record.id, { error: message }, this.now());
    }
  }

  private async lockPending(): Promise<void> {
    for (const record of this.o.store.open().filter((r) => r.status === "received")) await this.lock(record);
  }

  private async fillPending(): Promise<void> {
    const { store, clients, config } = this.o;
    for (const record of store.open().filter((r) => r.status === "locked")) {
      const intent = record.intent;
      if ((await this.sourceStatus(record)) !== SOURCE.locked) continue;
      if ((await this.fillStatus(record.id)) !== DESTINATION.none) {
        store.update(record.id, { status: "filled" }, this.now());
        continue;
      }
      if ((await this.qieTime()) > Number(intent.timing.fillDeadline)) continue;
      await this.ensureAllowance(intent.destination.amountOut);

      const call = {
        address: config.destination.executor,
        abi: destinationExecutorAbi,
        functionName: "fill",
        args: [intent, record.actionData],
        value: intent.destination.claimantGas + intent.destination.gasDrop,
      } as const;
      const gas = withHeadroom(await clients.destination.public.estimateContractGas({ ...call, account: clients.destination.filler.account }));
      const hash = await clients.destination.filler.writeContract({ ...call, gas, type: "legacy" });
      await this.confirm(record.id, "fill", hash, call.value);
      this.o.log("intent.filled", { id: record.id, tx: hash });
      store.update(record.id, { status: "filled", fillTx: hash }, this.now());
    }
  }

  /**
   * The executor pulls QUSDC from the filler on every fill, so the service approves it itself, once. Setup that lives
   * only in an operator's shell history is how a fresh deployment stalls: Stage 1 mainnet did, on 2026-11-27.
   * The executor is immutable and ownerless, and only pulls `amountOut` inside a fill the filler itself sends.
   */
  private async ensureAllowance(needed: bigint): Promise<void> {
    const { clients, config } = this.o;
    const filler = clients.destination.filler.account;
    const current = await clients.destination.public.readContract({
      address: config.destination.qusdc,
      abi: erc20Abi,
      functionName: "allowance",
      args: [filler.address, config.destination.executor],
    });
    if (current >= needed) return;
    const call = { address: config.destination.qusdc, abi: erc20Abi, functionName: "approve", args: [config.destination.executor, maxUint256] } as const;
    const gas = withHeadroom(await clients.destination.public.estimateContractGas({ ...call, account: filler }));
    const hash = await clients.destination.filler.writeContract({ ...call, gas, type: "legacy" });
    const receipt = await clients.destination.public.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`approve reverted in ${hash}`);
    this.o.log("filler.approved", { spender: config.destination.executor, tx: hash });
  }

  /**
   * The operator's redeem or refund on a source escrow. When the source is QIE (a departing intent), its estimates
   * get the same headroom and legacy type as every other QIE write; DepartEscrow shares SourceEscrow's claim/refund.
   */
  private async writeSource(chainId: bigint, data: Hex): Promise<Hex> {
    const { clients, config } = this.src(chainId);
    const tx = { to: config.escrow, data };
    if (this.o.config.direction !== "depart") return clients.operator.sendTransaction(tx);
    const gas = withHeadroom(await clients.public.estimateGas({ ...tx, account: clients.operator.account }));
    return clients.operator.sendTransaction({ ...tx, gas, type: "legacy" });
  }

  /** Redeem the Base lock for every one of our fills whose secret was revealed on QIE. */
  private async redeemRevealed(): Promise<void> {
    const { store, clients, config } = this.o;
    const latest = await this.scanHead();
    let from = store.cursor("revealed", config.destination.fromBlock);
    while (from <= latest) {
      const to = from + LOG_CHUNK - 1n < latest ? from + LOG_CHUNK - 1n : latest;
      const logs = await clients.destination.public.getContractEvents({
        address: config.destination.executor,
        abi: destinationExecutorAbi,
        eventName: "SecretRevealed",
        fromBlock: from,
        toBlock: to,
      });
      for (const log of logs) {
        const record = store.get(log.args.id!);
        if (record && !record.secret) {
          store.update(record.id, { status: "settled", secret: log.args.secret!, settleTx: log.transactionHash }, this.now());
          this.o.log("intent.settled", { id: record.id, tx: log.transactionHash });
        }
      }
      store.setCursor("revealed", to + 1n);
      from = to + 1n;
    }
    await this.reconcileSettled();

    for (const record of store.open().filter((r) => r.status === "settled" && r.secret)) {
      if ((await this.sourceStatus(record)) !== SOURCE.locked) {
        store.update(record.id, { status: "redeemed" }, this.now());
        continue;
      }
      const hash = await this.writeSource(record.intent.route.srcChainId, encodeFunctionData({ abi: sourceEscrowAbi, functionName: "claim", args: [record.id, record.secret!] }));
      await this.confirm(record.id, "redeem", hash);
      this.o.log("intent.redeemed", { id: record.id, tx: hash });
      store.update(record.id, { status: "redeemed", redeemTx: hash }, this.now());
    }
  }

  /**
   * Independent of the cursor: a fill that QIE reports settled while we hold no secret gets its SecretRevealed event
   * read by id, from the fill's block. Without this, one missed log would let the keeper refund a lock we earned.
   */
  private async reconcileSettled(): Promise<void> {
    const { store, clients, config } = this.o;
    for (const record of store.open().filter((r) => r.status === "filled" && r.fillTx && !r.secret)) {
      if ((await this.fillStatus(record.id)) !== DESTINATION.settled) continue;
      const fill = await clients.destination.public.getTransactionReceipt({ hash: record.fillTx! });
      const latest = await clients.destination.public.getBlockNumber();
      for (let from = fill.blockNumber; from <= latest; from += LOG_CHUNK) {
        const to = from + LOG_CHUNK - 1n < latest ? from + LOG_CHUNK - 1n : latest;
        const [log] = await clients.destination.public.getContractEvents({
          address: config.destination.executor,
          abi: destinationExecutorAbi,
          eventName: "SecretRevealed",
          args: { id: record.id },
          fromBlock: from,
          toBlock: to,
        });
        if (!log) continue;
        store.update(record.id, { status: "settled", secret: log.args.secret!, settleTx: log.transactionHash }, this.now());
        this.o.log("intent.settled", { id: record.id, tx: log.transactionHash, reconciled: true });
        break;
      }
    }
  }

  /**
   * Refund our own expired fills on QIE, and expired source locks to their depositors (earning the signed tip).
   * Eligibility is judged on each chain's latest block time, as the contracts judge it, never on the local clock.
   */
  private async refundExpired(): Promise<void> {
    const { store, clients, config } = this.o;
    const qieTime = await this.chainTime(clients.destination.public);
    const sourceTimes = new Map<number, number>();
    const sourceTime = async (chainId: bigint) => {
      const id = Number(chainId);
      if (!sourceTimes.has(id)) sourceTimes.set(id, await this.chainTime(this.src(chainId).clients.public));
      return sourceTimes.get(id)!;
    };
    for (const record of store.open()) {
      const t = record.intent.timing;
      const refundTxs = [...record.refundTxs];
      try {
        if (qieTime > Number(t.dstExpiry) && (await this.fillStatus(record.id)) === DESTINATION.filled) {
          const call = { address: config.destination.executor, abi: destinationExecutorAbi, functionName: "refund", args: [record.id] } as const;
          const gas = withHeadroom(await clients.destination.public.estimateContractGas({ ...call, account: clients.destination.operator.account }));
          const hash = await clients.destination.operator.writeContract({ ...call, gas, type: "legacy" });
          refundTxs.push(hash);
          await this.confirm(record.id, "fillRefund", hash);
          this.o.log("fill.refunded", { id: record.id, tx: hash });
        }
        if ((await sourceTime(record.intent.route.srcChainId)) >= Number(t.srcExpiry) && (await this.sourceStatus(record)) === SOURCE.locked) {
          const hash = await this.writeSource(record.intent.route.srcChainId, encodeFunctionData({ abi: sourceEscrowAbi, functionName: "refund", args: [record.id] }));
          refundTxs.push(hash);
          await this.confirm(record.id, "lockRefund", hash);
          this.o.log("lock.refunded", { id: record.id, tx: hash });
        }
      } catch (error) {
        this.o.log("keeper.failed", { id: record.id, error: (error as Error).message.split("\n")[0] });
      }
      if (refundTxs.length !== record.refundTxs.length) store.update(record.id, { refundTxs }, this.now());

      const source = await this.sourceStatus(record);
      const fill = await this.fillStatus(record.id);
      if (source === SOURCE.refunded && fill !== DESTINATION.filled && record.status !== "settled") {
        store.update(record.id, { status: "expired" }, this.now());
      }
    }
  }

  /**
   * A claim that reverted on-chain (for example, sent with too little gas) still put its secret in public calldata.
   * Resubmit it with enough gas before the claim window closes, so the depositor is paid (G5.3).
   */
  private async resubmitLeaked(): Promise<void> {
    const { store, clients, config } = this.o;
    const latest = await this.scanHead();
    // A reverted claim still uses its one-time key's nonce, so blocks are read only once a key behind an unsettled
    // fill has sent something. Reading every block was cheap on QIE but held the engine for a minute on Base.
    const unsettled = store.open().filter((r) => r.status === "filled");
    const sent = await Promise.all(unsettled.map((r) => clients.destination.public.getTransactionCount({ address: r.intent.destination.claimant, blockNumber: latest })));
    if (!sent.some((n) => n > 0)) {
      store.setCursor("leaked", latest + 1n);
      return;
    }
    const start = store.cursor("leaked", latest);
    const end = start + SCAN_BLOCKS_PER_TICK < latest ? start + SCAN_BLOCKS_PER_TICK : latest;
    for (let n = start; n <= end; n++) {
      const block = await clients.destination.public.getBlock({ blockNumber: n, includeTransactions: true });
      for (const tx of block.transactions) {
        if (typeof tx === "string" || tx.to?.toLowerCase() !== config.destination.executor.toLowerCase()) continue;
        if (!tx.input.startsWith(CLAIM_SELECTOR)) continue;
        const receipt = await clients.destination.public.getTransactionReceipt({ hash: tx.hash });
        if (receipt.status === "success") continue;
        const { args } = decodeFunctionData({ abi: destinationExecutorAbi, data: tx.input });
        const [intent, secret] = args as readonly [Intent, Hex];
        const id = intentId(intent);
        if ((await this.fillStatus(id)) !== DESTINATION.filled) continue;
        if ((await this.qieTime()) > Number(intent.timing.dstExpiry)) continue;
        const required = await clients.destination.public.readContract({
          address: config.destination.executor,
          abi: destinationExecutorAbi,
          functionName: "requiredClaimGas",
          args: [intent],
        });
        const hash = await clients.destination.operator.writeContract({
          address: config.destination.executor,
          abi: destinationExecutorAbi,
          functionName: "claim",
          args: [intent, secret],
          gas: required + CLAIM_GAS_OVERHEAD,
          type: "legacy",
        });
        await this.confirm(id, "claimResubmission", hash);
        this.o.log("claim.resubmitted", { id, leakedIn: tx.hash, tx: hash });
        if (store.get(id)) store.update(id, { settleTx: hash }, this.now());
      }
    }
    store.setCursor("leaked", end + 1n);
  }

  async status(id: Hex) {
    const record = this.o.store.get(id);
    if (!record) return null;
    const [source, fill] = await Promise.all([this.sourceStatus(record), this.fillStatus(id)]);
    return { record, onchain: { source, fill } };
  }

  /** Whether any intent still needs the loop: locking, filling, settling, redeeming or refunding. */
  busy(): boolean {
    return this.o.store.open().length > 0;
  }

  private healthCache: { at: number; value: Awaited<ReturnType<Engine["readHealth"]>> } | null = null;

  /**
   * Cached for 15 s: every open page polls it, and on Cloudflare the public endpoints behind Cloudflare's own rate
   * limiter count all of the Worker's reads together (they answered 429 in 2 ms from inside the object, 2026-11-28).
   */
  async health() {
    if (this.healthCache && Date.now() - this.healthCache.at < 15_000) return this.healthCache.value;
    const value = await this.readHealth();
    this.healthCache = { at: Date.now(), value };
    return value;
  }

  private async readHealth() {
    const { clients, config } = this.o;
    const limit = this.o.chainTimeoutMs ?? 4_000;
    const started = Date.now();
    const took: Record<string, number> = {};
    const errors: Record<string, string> = {};
    const reason = (error: unknown) => (error as Error).message.split("\n")[0]!;
    const core = await within(Promise.all([
      this.availableInventory(),
      clients.destination.public.readContract({
        address: config.destination.qusdc,
        abi: erc20Abi,
        functionName: "allowance",
        args: [this.accounts.filler, config.destination.executor],
      }),
      clients.destination.public.getBalance({ address: this.accounts.filler }),
      clients.source.public.getBalance({ address: this.accounts.operator }),
      clients.destination.public.getBlockNumber(),
      clients.source.public.getBlockNumber(),
    ]), limit).catch((error) => {
      errors.core = reason(error);
      return null;
    });
    took.core = Date.now() - started;
    const [inventory, allowance, fillerGas, sourceGas, qieBlock, baseBlock] = core ?? [];
    // One slow chain must not hold up the whole report: a public RPC that stalls for a client stalls every read of it.
    const sources = await Promise.all(
      [...this.sourceClients().entries()].map(async ([chainId, c]) => {
        const escrow = sourceOf(config, chainId)!.escrow;
        const at = Date.now();
        try {
          const [operatorGas, block] = await within(Promise.all([c.public.getBalance({ address: this.accounts.operator }), c.public.getBlockNumber()]), limit);
          return { chainId, escrow, operatorGas, block, took: Date.now() - at };
        } catch (error) {
          return { chainId, escrow, error: reason(error), took: Date.now() - at };
        }
      }),
    );
    // Prices are for display here; a refresh in progress must not hold the report.
    const at = Date.now();
    const market = await within(this.o.market.read(), 3_000).catch((error) => {
      errors.market = reason(error);
      return null;
    });
    took.market = Date.now() - at;
    return {
      network: config.network,
      build: this.o.build ?? null,
      /** "depart" serves QIE → Base: the source is QIE and the destination Base, so qieBlock and baseBlock swap. */
      direction: config.direction ?? "arrive",
      accounts: this.accounts,
      inventory,
      /** QUSDC the executor may pull from the filler; the engine tops this up before a fill if it runs short. */
      allowance,
      fillerGas,
      sourceGas,
      qieBlock,
      baseBlock,
      /** Every source chain served: its escrow, the operator's gas for locks and redemptions, and its head. */
      sources,
      market: market ? { ethUsd: market.ethUsd, qieUsd: market.qieUsd, at: market.at, degraded: market.degraded } : null,
      took,
      errors,
    };
  }

  /** The filler's books from its own receipts (see economics.ts). */
  async economics(): Promise<EconomicsSummary> {
    await this.repairGasPrices();
    const { at: _at, degraded: _degraded, ...prices } = await this.o.market.read();
    return summarize(this.o.store.all(), this.o.config.network, prices, this.o.config.direction ?? "arrive");
  }

  private async availableInventory(): Promise<bigint> {
    const { clients, config } = this.o;
    return clients.destination.public.readContract({
      address: config.destination.qusdc,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [this.accounts.filler],
    });
  }

  private async sourceStatus(record: IntentRecord): Promise<number> {
    const source = this.src(record.intent.route.srcChainId);
    const lock = await source.clients.public.readContract({
      address: source.config.escrow,
      abi: sourceEscrowAbi,
      functionName: "locks",
      args: [record.id],
    });
    return lock[0];
  }

  private sourceClients(): Map<number, SourceClients> {
    return this.o.clients.sources ?? new Map([[this.o.config.source.chainId, this.o.clients.source]]);
  }

  /** The source chain an intent locks on: its configuration and clients. An unknown chain is refused. */
  private src(chainId: bigint | number): { config: SourceConfig; clients: SourceClients } {
    const config = sourceOf(this.o.config, chainId);
    const clients = this.sourceClients().get(Number(chainId));
    if (!config || !clients) throw new Rejected(`unsupported source chain ${chainId}`);
    return { config, clients };
  }

  private async fillStatus(id: Hex): Promise<number> {
    const fill = await this.o.clients.destination.public.readContract({
      address: this.o.config.destination.executor,
      abi: destinationExecutorAbi,
      functionName: "fills",
      args: [id],
    });
    return fill[0];
  }

  /**
   * Waits for a transaction, records what it cost in the intent's ledger (whether it succeeded or reverted), and throws
   * if it reverted, so a reverted write is never recorded as done.
   */
  private async confirm(id: Hex, purpose: Spend["purpose"], hash: Hex, value = 0n, confirmations = 1): Promise<void> {
    const chain = purpose === "fill" || purpose === "fillRefund" || purpose === "claimResubmission" ? "destination" : "source";
    const chainId = chain === "source" ? Number(this.o.store.get(id)?.intent.route.srcChainId ?? this.o.config.source.chainId) : undefined;
    const client = chainId !== undefined ? this.src(chainId).clients.public : this.o.clients.destination.public;
    const receipt = await client.waitForTransactionReceipt({ hash, confirmations });
    const gasPrice = receipt.effectiveGasPrice ?? (await this.paidGasPrice(chain, hash, chainId));
    const record = this.o.store.get(id);
    if (record) {
      const spend: Spend = {
        purpose,
        chain,
        ...(chainId !== undefined ? { chainId } : {}),
        tx: hash,
        ok: receipt.status === "success",
        gasUsed: receipt.gasUsed,
        gasPrice,
        // A chain defined without viem's OP-stack formatter reports l1Fee as hex.
        l1Fee: BigInt((receipt as { l1Fee?: bigint | string | null }).l1Fee ?? 0n),
        value,
        at: this.now(),
      };
      this.o.store.update(id, { spend: [...(record.spend ?? []), spend] }, this.now());
    }
    if (receipt.status !== "success") throw new Error(`${purpose} reverted in ${hash}`);
  }

  /** QIE's receipts for legacy transactions omit effectiveGasPrice; the transaction's own gas price is what was paid. */
  private async paidGasPrice(chain: Spend["chain"], hash: Hex, chainId?: number): Promise<bigint> {
    const client = chain === "source" ? this.src(chainId ?? this.o.config.source.chainId).clients.public : this.o.clients.destination.public;
    return (await client.getTransaction({ hash })).gasPrice ?? 0n;
  }

  /** Spends recorded before confirm() fell back to the transaction's gas price have none; fill them in from the chain. */
  private async repairGasPrices(): Promise<void> {
    for (const record of this.o.store.all()) {
      const missing = (record.spend ?? []).filter((s) => s.gasPrice == null);
      const unformatted = (record.spend ?? []).some((s) => typeof s.l1Fee !== "bigint");
      if (missing.length === 0 && !unformatted) continue;
      const paid = new Map(await Promise.all(missing.map(async (s) => [s.tx, await this.paidGasPrice(s.chain, s.tx, s.chainId)] as const)));
      const current = this.o.store.get(record.id)!;
      const spend = (current.spend ?? []).map((s) => ({
        ...s,
        ...(s.gasPrice == null && paid.has(s.tx) ? { gasPrice: paid.get(s.tx)! } : {}),
        l1Fee: BigInt(s.l1Fee ?? 0n),
      }));
      this.o.store.update(record.id, { spend }, current.updatedAt);
      this.o.log("filler.gasPricesRepaired", { id: record.id, count: paid.size });
    }
  }

  private async chainTime(client: PublicClient): Promise<number> {
    return Number((await client.getBlock({ blockTag: "latest" })).timestamp);
  }

  private async scanHead(): Promise<bigint> {
    const head = await this.o.clients.destination.public.getBlockNumber();
    return head > HEAD_LAG ? head - HEAD_LAG : 0n;
  }

  private async qieTime(): Promise<number> {
    const block = await this.o.clients.destination.public.getBlock({ blockTag: "latest" });
    return Math.max(this.now(), Number(block.timestamp));
  }


  private domains = new Map<number, UsdcDomain>();

  /** The source USDC's EIP-712 domain, with the name read from the token ("USDC" on Base Sepolia, "USD Coin" on Base). */
  private async usdcDomain(chainId: bigint | number): Promise<UsdcDomain> {
    const cached = this.domains.get(Number(chainId));
    if (cached) return cached;
    const source = this.src(chainId);
    const name = await source.clients.public.readContract({
      address: source.config.usdc,
      abi: [{ type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] }] as const,
      functionName: "name",
    });
    const domain = { name, version: "2", chainId: source.config.chainId, verifyingContract: source.config.usdc };
    this.domains.set(Number(chainId), domain);
    return domain;
  }
}
