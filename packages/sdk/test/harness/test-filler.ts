import { type Intent, destinationExecutorAbi, intentId, sourceEscrowAbi } from "@landfall/protocol";
import { type Hex, createPublicClient, http } from "viem";

import { toJson } from "../../src/codec.js";
import type { Quote, QuoteRequest, Relayer } from "../../src/relayer.js";
import { ACCOUNTS, type Deployment, type LocalChain, wallet } from "@landfall/testkit";

/**
 * An honest, scripted relayer and filler for the client tests: quotes, submits Base locks, fills on QIE when told
 * to, and redeems on Base from revealed secrets. The production service (services/filler) implements the same roles.
 */
export class TestFiller implements Relayer {
  autoFill = true;
  readonly received: string[] = [];
  private readonly baseReader;
  private readonly qieReader;

  constructor(
    private readonly base: LocalChain,
    private readonly qie: LocalChain,
    private readonly d: Deployment,
    private readonly clock: () => number,
  ) {
    this.baseReader = createPublicClient({ transport: http(base.url) });
    this.qieReader = createPublicClient({ transport: http(qie.url) });
  }

  async quote(request: QuoteRequest): Promise<Quote> {
    this.received.push(toJson(request));
    return {
      filler: ACCOUNTS.filler.address,
      fillerPayout: ACCOUNTS.filler.address,
      amountIn: request.amountIn,
      amountOut: (request.amountIn * 995n) / 1000n,
      gasDrop: request.gasDrop ? 50_000_000_000_000_000n : 0n,
      claimantGas: 3_000_000_000_000_000n,
      maxRefundTip: request.amountIn / 20n,
      windows: { lock: 600, fill: 300, claim: 1_500, settlementGap: 10_800 },
      expiresAt: this.clock() + 60,
    };
  }

  async submit(intent: Intent, signature: Hex, actionData: Hex): Promise<void> {
    this.received.push(toJson({ intent, signature, actionData }));
    const operator = wallet(this.base, ACCOUNTS.operator);
    const hash = await operator.writeContract({
      address: this.d.escrow,
      abi: sourceEscrowAbi,
      functionName: "lock",
      args: [intent, signature],
      account: operator.account,
      chain: operator.chain,
    });
    await this.baseReader.waitForTransactionReceipt({ hash });
    if (this.autoFill) await this.fill(intent, actionData);
  }

  async fill(intent: Intent, data: Hex = "0x"): Promise<void> {
    const filler = wallet(this.qie, ACCOUNTS.filler);
    const hash = await filler.writeContract({
      address: this.d.executor,
      abi: destinationExecutorAbi,
      functionName: "fill",
      args: [intent, data],
      value: intent.destination.claimantGas + intent.destination.gasDrop,
      account: filler.account,
      chain: filler.chain,
    });
    await this.qieReader.waitForTransactionReceipt({ hash });
  }

  /** Redeem every lock whose secret has been revealed on QIE. */
  async redeem(): Promise<number> {
    const revealed = await this.qieReader.getContractEvents({
      address: this.d.executor,
      abi: destinationExecutorAbi,
      eventName: "SecretRevealed",
      fromBlock: 0n,
    });
    let redeemed = 0;
    for (const log of revealed) {
      const [status] = await this.baseReader.readContract({
        address: this.d.escrow,
        abi: sourceEscrowAbi,
        functionName: "locks",
        args: [log.args.id!],
      });
      if (status !== 1) continue;
      const operator = wallet(this.base, ACCOUNTS.operator);
      const hash = await operator.writeContract({
        address: this.d.escrow,
        abi: sourceEscrowAbi,
        functionName: "claim",
        args: [log.args.id!, log.args.secret!],
        account: operator.account,
        chain: operator.chain,
      });
      await this.baseReader.waitForTransactionReceipt({ hash });
      redeemed++;
    }
    return redeemed;
  }

  async refundFill(intent: Intent): Promise<void> {
    const operator = wallet(this.qie, ACCOUNTS.operator);
    const hash = await operator.writeContract({
      address: this.d.executor,
      abi: destinationExecutorAbi,
      functionName: "refund",
      args: [intentId(intent)],
      account: operator.account,
      chain: operator.chain,
    });
    await this.qieReader.waitForTransactionReceipt({ hash });
  }
}
