import type { Intent } from "@landfall/protocol";
import type { Address, Hex } from "viem";

import { fromJson, toJson } from "./codec.js";

export type ActionRequest =
  | { kind: "arrive"; recipient: Address }
  | { kind: "pay"; name: string }
  | { kind: "action"; adapter: Address; data: Hex; gasLimit: bigint };

/** What the depositor asks a filler to quote. It never contains the secret, which does not exist yet. */
export interface QuoteRequest {
  srcChainId: number;
  depositor: Address;
  amountIn: bigint;
  action: ActionRequest;
  /** Ask for QIE to be delivered for gas (paid for in the fee). Defaults to true for Arrive, false otherwise. */
  gasDrop?: boolean;
}

/**
 * Everything the fee pays for, in USDC base units (6 decimals); the parts sum to `amountIn - amountOut`. Nobody
 * subsidizes an intent: each part is a cost the filler fronts or bears, priced from live mainnet conditions.
 */
export interface QuoteCosts {
  /** Base gas for the lock and for the filler's redemption. */
  sourceGas: bigint;
  /** QIE gas for the fill. */
  destinationGas: bigint;
  /** The gas grant to the depositor's one-time claim key. */
  claimGas: bigint;
  /** The QIE delivered to the depositor for gas; zero when not requested. */
  gasDrop: bigint;
  /** Moving repaid USDC from Base back to QUSDC on QIE in bulk. */
  rebalancing: bigint;
  /** The filler's margin. */
  margin: bigint;
}

/** The filler's terms. Windows are durations in seconds, applied from the moment the depositor prepares. */
export interface Quote {
  filler: Address;
  fillerPayout: Address;
  amountIn: bigint;
  amountOut: bigint;
  gasDrop: bigint;
  claimantGas: bigint;
  maxRefundTip: bigint;
  windows: { lock: number; fill: number; claim: number; settlementGap: number };
  expiresAt: number;
  /** The fee, itemized. Optional for compatibility with fillers that do not itemize. */
  costs?: QuoteCosts;
  /** The prices the costs were computed from (USD per ETH and per QIE), and any source that had to fall back. */
  prices?: { ethUsd: number; qieUsd: number; at: number; degraded?: string[] };
}

export interface Relayer {
  quote(request: QuoteRequest): Promise<Quote>;
  /**
   * Hand the signed intent to the relayer, which submits the Base lock (anyone else could submit it too). Action
   * intents also carry the adapter call data the filler must store at fill time; the intent commits to its hash.
   */
  submit(intent: Intent, signature: Hex, actionData: Hex): Promise<void>;
}

export class HttpRelayer implements Relayer {
  constructor(
    private readonly baseUrl: string,
    // Looked up per call and never detached from globalThis: browsers reject a `fetch` called as a method of another object.
    private readonly fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async quote(request: QuoteRequest): Promise<Quote> {
    return this.post<Quote>("/v1/quote", request);
  }

  async submit(intent: Intent, signature: Hex, actionData: Hex): Promise<void> {
    await this.post("/v1/intents", { intent, signature, actionData });
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const response = await this.fetchImpl(new URL(path, this.baseUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: toJson(body),
    });
    if (!response.ok) throw new Error(`relayer ${path} failed: ${response.status} ${await response.text()}`);
    return fromJson<T>(await response.text());
  }
}
