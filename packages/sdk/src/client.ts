import {
  ActionKind,
  INTENT_VERSION,
  type Intent,
  type UsdcDomain,
  departEscrowAbi,
  generateSecret,
  hashSecret,
  intentId,
  receiveAuthorization,
  sourceEscrowAbi,
} from "@landfall/protocol";
import {
  type Address,
  type Hex,
  bytesToHex,
  domainSeparator,
  encodeFunctionData,
  erc20Abi,
  keccak256,
  parseAbi,
  zeroAddress,
  zeroHash,
} from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";

import { type ChainEndpoints, ChainReader, NetworkUnavailable, broadcast, signClaim } from "./chain.js";
import { type ChainView, type Decision, decide } from "./decide.js";
import { resolveQieName } from "./names.js";
import { verifySession } from "./recovery.js";
import type { ActionRequest, Quote, Relayer } from "./relayer.js";
import type { Session } from "./session.js";
import type { SessionStore } from "./store.js";

export interface LandfallClientConfig {
  endpoints: ChainEndpoints;
  /** EIP-712 domain of the source chain's USDC; its verifying contract is the source token. */
  /**
   * The source token's EIP-712 domain. For a departure (QUSDC leaving QIE) only `verifyingContract` is used: it is the
   * QUSDC token, which has no EIP-3009.
   */
  usdcDomain: UsdcDomain;
  /**
   * "depart" when the source is a DepartEscrow on QIE: the depositor locks QUSDC with two transactions of their own
   * (lockCalls) instead of signing an authorization. Default: "arrive".
   */
  direction?: "arrive" | "depart";
  qusdc: Address;
  qieIds: { free: Address; paid: Address };
  relayer: Relayer;
  store: SessionStore;
  /** Never reveal later than this many seconds before the claim deadline. Default 300. */
  revealMarginSeconds?: number;
  /**
   * Reject quotes whose fee exceeds both this share of the amount (default 100, 1%) and `maxFlatFee` (USDC base
   * units, default 50,000: 0.05 USDC). The flat allowance lets small intents carry their real network costs.
   */
  maxFeeBps?: number;
  maxFlatFee?: bigint;
  clock?: () => number;
}

export interface PrepareRequest {
  depositor: Address;
  amountIn: bigint;
  action: ActionRequest;
  /** The depositor's own address on QIE. Required explicitly: a smart wallet's address may not exist there. */
  fallbackRecipient: Address;
  refundTo?: Address;
  /** Accept delivery to the fallback when the action cannot execute ("execute or deliver"). */
  acceptFallback: boolean;
  /** Have QIE delivered for gas, paid for in the fee. Defaults to true for Arrive, false otherwise. */
  gasDrop?: boolean;
  /** Where that QIE goes. Defaults to an Arrive's recipient, who acts on QIE next; otherwise the fallback recipient. */
  gasDropTo?: Address;
}

export interface StepResult {
  decision: Decision;
  session: Session;
  /** What both chains reported for this step; absent when a network was unavailable. */
  view?: ChainView;
}

export class QuoteRejected extends Error {
  override readonly name = "QuoteRejected";
}

/** The configured USDC domain does not match the token on-chain, so every authorization would fail to verify. */
export class DomainMismatch extends Error {
  override readonly name = "DomainMismatch";
}

export class LandfallClient {
  readonly chains: ChainReader;
  private readonly margin: number;
  private readonly maxFeeBps: bigint;
  private readonly maxFlatFee: bigint;
  private readonly clock: () => number;
  private domainChecked = false;

  constructor(private readonly config: LandfallClientConfig) {
    this.chains = new ChainReader(config.endpoints);
    this.margin = config.revealMarginSeconds ?? 300;
    this.maxFeeBps = BigInt(config.maxFeeBps ?? 100);
    this.maxFlatFee = config.maxFlatFee ?? 50_000n;
    this.clock = config.clock ?? (() => Math.floor(Date.now() / 1000));
  }

  /**
   * Quote, build and persist an intent. The secret and claim key are generated here and stored before anything is
   * signed, so closing the tab after signing can never lose them.
   */
  async prepare(request: PrepareRequest): Promise<Session> {
    if (this.config.direction !== "depart") await this.checkUsdcDomain();
    const quote = await this.config.relayer.quote({
      srcChainId: this.config.endpoints.source.chainId,
      depositor: request.depositor,
      amountIn: request.amountIn,
      action: request.action,
      gasDrop: request.gasDrop ?? request.action.kind === "arrive",
    });
    this.validateQuote(quote, request);

    const action = await this.buildAction(request.action);
    const secret = generateSecret();
    const claimKey = generatePrivateKey();
    const now = this.clock();
    const lockDeadline = BigInt(now + quote.windows.lock);
    const fillDeadline = lockDeadline + BigInt(quote.windows.fill);
    const dstExpiry = fillDeadline + BigInt(quote.windows.claim);

    const intent: Intent = {
      version: INTENT_VERSION,
      route: {
        srcChainId: BigInt(this.config.endpoints.source.chainId),
        srcEscrow: this.config.endpoints.source.escrow,
        dstChainId: BigInt(this.config.endpoints.qie.chainId),
        dstExecutor: this.config.endpoints.qie.executor,
        filler: quote.filler,
        fillerPayout: quote.fillerPayout,
      },
      source: {
        depositor: request.depositor,
        token: this.config.usdcDomain.verifyingContract,
        amountIn: request.amountIn,
        refundTo: request.refundTo ?? request.depositor,
        maxRefundTip: quote.maxRefundTip,
      },
      destination: {
        token: this.config.qusdc,
        amountOut: quote.amountOut,
        gasDrop: quote.gasDrop,
        gasDropTo: request.gasDropTo ?? (request.action.kind === "arrive" ? request.action.recipient : request.fallbackRecipient),
        claimantGas: quote.claimantGas,
        claimant: privateKeyToAddress(claimKey),
        fallbackRecipient: request.fallbackRecipient,
      },
      action: action.fields,
      timing: {
        validAfter: 0n,
        lockDeadline,
        fillDeadline,
        dstExpiry,
        srcExpiry: dstExpiry + BigInt(quote.windows.settlementGap),
      },
      hashlock: hashSecret(secret),
      salt: bytesToHex(crypto.getRandomValues(new Uint8Array(32))),
    };

    const session: Session = {
      version: 1,
      id: intentId(intent),
      intent,
      secret,
      claimKey,
      actionData: action.data,
      signature: null,
      acceptFallback: request.acceptFallback,
      status: "prepared",
      claimTx: null,
      revealAttempts: [],
      outcome: null,
      ...(quote.costs ? { costs: quote.costs } : {}),
      ...(quote.prices ? { prices: quote.prices } : {}),
      createdAt: now,
      updatedAt: now,
    };
    verifySession(session);
    await this.config.store.put(session);
    return session;
  }

  /** The typed data the depositor's wallet signs. */
  authorization(session: Session) {
    return receiveAuthorization(session.intent, this.config.usdcDomain);
  }

  /** Record the depositor's signature after checking it (EOA or ERC-1271) against the source chain. */
  /** Leaving QIE: the depositor's two transactions on QIE, in order. Approve exactly the amount, then lock. */
  lockCalls(session: Session): { to: Hex; data: Hex }[] {
    if (this.config.direction !== "depart") throw new Error("only a departing intent is locked by its depositor");
    const { intent } = session;
    return [
      { to: intent.source.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [intent.route.srcEscrow, intent.source.amountIn] }) },
      { to: intent.route.srcEscrow, data: encodeFunctionData({ abi: departEscrowAbi, functionName: "lock", args: [intent] }) },
    ];
  }

  /** Leaving QIE: once the depositor's lock is mined, confirm it on chain and make the session ready to submit. */
  async confirmLock(id: Hex): Promise<Session> {
    const session = await this.load(id);
    if ((await this.chains.sourceStatus(id)) !== "locked") throw new Error("the lock is not on QIE yet");
    return this.save({ ...session, signature: "0x", status: "signed" });
  }

  async attachSignature(id: Hex, signature: Hex): Promise<Session> {
    const session = await this.load(id);
    if (this.config.direction === "depart") throw new Error("a departing intent is authorized by its lock, not a signature");
    const valid = await this.chains.source.verifyTypedData({
      address: session.intent.source.depositor,
      ...this.authorization(session),
      signature,
    });
    if (!valid) throw new Error("signature does not authorize this intent");
    return this.save({ ...session, signature, status: "signed" });
  }

  async submit(id: Hex): Promise<Session> {
    const session = await this.load(id);
    if (!session.signature) throw new Error("intent is not signed");
    await this.config.relayer.submit(session.intent, session.signature, session.actionData);
    return this.save({ ...session, status: "submitted" });
  }

  async observe(session: Session): Promise<ChainView> {
    const [times, source, destination] = await Promise.all([
      this.chains.times(this.clock()),
      this.chains.sourceStatus(session.id),
      this.chains.destination(session.intent),
    ]);
    const preview = destination.status === "filled" ? await this.chains.preview(session.intent, session.actionData) : null;
    return {
      ...times,
      source,
      destination: destination.status,
      destinationConsistent: destination.consistent,
      preview,
    };
  }

  /**
   * Advance one step: observe both chains, decide with the safety rules, and perform the decided action when it is
   * the client's to perform (submit, reveal, retry). Safe to call repeatedly and from a fresh process.
   */
  async step(id: Hex): Promise<StepResult> {
    let session = await this.load(id);
    let view: ChainView;
    try {
      view = await this.observe(session);
    } catch (error) {
      if (error instanceof NetworkUnavailable) {
        return { decision: { action: "wait", reason: error.message }, session };
      }
      throw error;
    }

    const decision = decide(session, view, this.margin);
    switch (decision.action) {
      case "submit":
        session = await this.submit(id);
        break;
      case "reveal":
      case "retryClaim":
        session = await this.sendClaim(session);
        break;
      case "done": {
        const status = decision.result;
        const outcome =
          status === "settled"
            ? await this.chains.settlementOutcome(session.intent, session.revealAttempts.map((a) => a.txHash))
            : null;
        if (session.status !== status || session.outcome !== outcome) session = await this.save({ ...session, status, outcome });
        break;
      }
      default:
        break;
    }
    return { decision, session, view };
  }

  /** A refund call any account can send once `srcExpiry` has passed (the depositor needs no gas: a keeper earns the tip). */
  refundTransaction(session: Session): { to: Address; data: Hex } {
    return {
      to: this.config.endpoints.source.escrow,
      data: encodeFunctionData({ abi: sourceEscrowAbi, functionName: "refund", args: [session.id] }),
    };
  }

  async load(id: Hex): Promise<Session> {
    const session = await this.config.store.get(id);
    if (!session) throw new Error(`no session ${id}`);
    return session;
  }

  /** Persist first, then broadcast: once a claim exists the client must always know the secret may be public. */
  private async sendClaim(session: Session): Promise<Session> {
    let current = session;
    if (!current.claimTx) {
      const { raw, hash } = await signClaim(this.chains, current.intent, current.secret, current.claimKey);
      current = await this.save({
        ...current,
        status: "revealing",
        claimTx: raw,
        revealAttempts: [...current.revealAttempts, { at: this.clock(), txHash: hash }],
      });
    } else {
      current = await this.save({
        ...current,
        status: "revealing",
        revealAttempts: [...current.revealAttempts, { at: this.clock(), txHash: keccak256(current.claimTx) }],
      });
    }
    try {
      await broadcast(this.chains, current.claimTx!);
    } catch (error) {
      if (!(error instanceof NetworkUnavailable)) throw error;
    }
    return current;
  }

  /** Compare the configured EIP-712 domain with the token's own DOMAIN_SEPARATOR, once per client. */
  async checkUsdcDomain(): Promise<void> {
    if (this.domainChecked) return;
    const onchain = await this.chains.source.readContract({
      address: this.config.usdcDomain.verifyingContract,
      abi: parseAbi(["function DOMAIN_SEPARATOR() view returns (bytes32)"]),
      functionName: "DOMAIN_SEPARATOR",
    });
    if (onchain.toLowerCase() !== domainSeparator({ domain: this.config.usdcDomain }).toLowerCase()) {
      throw new DomainMismatch(`configured USDC domain "${this.config.usdcDomain.name}" does not match the token on-chain`);
    }
    this.domainChecked = true;
  }

  private async save(session: Session): Promise<Session> {
    const updated = { ...session, updatedAt: this.clock() };
    await this.config.store.put(updated);
    return updated;
  }

  private validateQuote(quote: Quote, request: PrepareRequest): void {
    if (quote.amountIn !== request.amountIn) throw new QuoteRejected("quote is for a different amount");
    if (quote.amountOut <= 0n || quote.amountOut > quote.amountIn) throw new QuoteRejected("quote amount out is invalid");
    const fee = quote.amountIn - quote.amountOut;
    if (fee * 10_000n > quote.amountIn * this.maxFeeBps && fee > this.maxFlatFee) {
      throw new QuoteRejected("quote fee exceeds the client's limit");
    }
    if (!(request.gasDrop ?? request.action.kind === "arrive") && quote.gasDrop > 0n) {
      throw new QuoteRejected("quote adds a gas drop that was not requested");
    }
    if (quote.costs) {
      const c = quote.costs;
      if (c.sourceGas + c.destinationGas + c.claimGas + c.gasDrop + c.rebalancing + c.margin !== fee) {
        throw new QuoteRejected("quote's itemized costs do not add up to its fee");
      }
    }
    if (quote.maxRefundTip > quote.amountIn) throw new QuoteRejected("refund tip exceeds the amount");
    if (quote.expiresAt <= this.clock()) throw new QuoteRejected("quote expired");
    const w = quote.windows;
    if ([w.lock, w.fill, w.claim, w.settlementGap].some((d) => !Number.isInteger(d) || d <= 0)) {
      throw new QuoteRejected("quote windows are invalid");
    }
    if (w.claim <= this.margin) throw new QuoteRejected("claim window is shorter than the reveal margin");
  }

  private async buildAction(action: ActionRequest): Promise<{ fields: Intent["action"]; data: Hex }> {
    const empty = { name: "", adapter: zeroAddress, dataHash: zeroHash, gasLimit: 0n } as const;
    if (action.kind === "arrive") {
      return { fields: { kind: ActionKind.Arrive, recipient: action.recipient, ...empty }, data: "0x" };
    }
    if (action.kind === "pay") {
      const name = action.name.trim().toLowerCase();
      const resolved = await resolveQieName(this.chains.qie, this.config.qieIds, name);
      return { fields: { kind: ActionKind.Pay, recipient: resolved, ...empty, name }, data: "0x" };
    }
    return {
      fields: {
        kind: ActionKind.Action,
        recipient: zeroAddress,
        name: "",
        adapter: action.adapter,
        dataHash: keccak256(action.data),
        gasLimit: action.gasLimit,
      },
      data: action.data,
    };
  }
}
