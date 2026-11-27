import {
  type Intent,
  destinationExecutorAbi,
  intentId,
  sourceEscrowAbi,
} from "@landfall/protocol";
import {
  type Address,
  type Hex,
  type PublicClient,
  createPublicClient,
  encodeFunctionData,
  fallback,
  http,
  keccak256,
  parseEventLogs,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

import type { DestinationStatus, SourceStatus } from "./decide.js";
import { OUTCOME_BY_INDEX, type SettlementOutcome } from "./session.js";

const SOURCE_STATUS: SourceStatus[] = ["none", "locked", "claimed", "refunded"];
const DESTINATION_STATUS: DestinationStatus[] = ["none", "filled", "settled", "expired"];
const PROGRESS: Record<DestinationStatus, number> = { none: 0, filled: 1, settled: 2, expired: 2 };
const PREVIEW_OUTCOME: Record<number, SettlementOutcome> = OUTCOME_BY_INDEX;

/** Gas added on top of `requiredClaimGas` for intrinsic cost, calldata and the checks before settlement. */
const CLAIM_GAS_OVERHEAD = 250_000n;
/** Public endpoints cap eth_getLogs ranges (QIE testnet: 10,000 blocks). */
const LOG_WINDOW = 9_000n;
/** Log windows requested at once when scanning long ranges (a day on Base is 432,000 blocks). */
const SCAN_CONCURRENCY = 6;

export interface ChainEndpoints {
  /** Source reads never gate a reveal, so the endpoints are tried in order rather than polled for agreement. */
  source: { chainId: number; rpcUrls: string[]; escrow: Address };
  qie: { chainId: number; rpcUrls: string[]; executor: Address; quorum?: number };
}

export interface DestinationRead {
  status: DestinationStatus;
  consistent: boolean;
  respondents: number;
}

export class NetworkUnavailable extends Error {
  override readonly name = "NetworkUnavailable";
}

/** Reads both chains. QIE reads go to every endpoint and are only trusted when enough of them agree. */
export class ChainReader {
  readonly source: PublicClient;
  readonly qie: PublicClient[];
  private readonly quorum: number;

  constructor(readonly endpoints: ChainEndpoints) {
    if (endpoints.source.rpcUrls.length === 0) throw new Error("no source endpoint");
    this.source = createPublicClient({
      transport: fallback(endpoints.source.rpcUrls.map((url) => http(url, { retryCount: 1 }))),
      cacheTime: 0,
    });
    this.qie = endpoints.qie.rpcUrls.map((url) => createPublicClient({ transport: http(url, { retryCount: 1 }), cacheTime: 0 }));
    this.quorum = endpoints.qie.quorum ?? endpoints.qie.rpcUrls.length;
    if (this.quorum < 1 || this.quorum > this.qie.length) throw new Error("invalid QIE quorum");
  }

  async sourceStatus(id: Hex): Promise<SourceStatus> {
    try {
      const lock = await this.source.readContract({
        address: this.endpoints.source.escrow,
        abi: sourceEscrowAbi,
        functionName: "locks",
        args: [id],
      });
      return SOURCE_STATUS[lock[0]] ?? "none";
    } catch (error) {
      throw new NetworkUnavailable(`source chain unreachable: ${(error as Error).message}`);
    }
  }

  /**
   * The fill as the reachable endpoints report it, read as the least advanced of their views: endpoints a block apart
   * are normal, and the least advanced view never lets the client reveal early. Inconsistent (a conflict, not lag) if
   * any reported fill does not carry exactly this intent's filler, amount, gas drop, expiry and hashlock, or if
   * endpoints disagree on a final state. Unavailable below quorum.
   */
  async destination(intent: Intent): Promise<DestinationRead> {
    const id = intentId(intent);
    const results = await Promise.allSettled(
      this.qie.map((client) =>
        client.readContract({
          address: this.endpoints.qie.executor,
          abi: destinationExecutorAbi,
          functionName: "fills",
          args: [id],
        }),
      ),
    );
    const fills = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (fills.length < this.quorum) {
      throw new NetworkUnavailable(`only ${fills.length} of ${this.quorum} required QIE endpoints responded`);
    }

    const views = fills.map(([status, filler, amountOut, gasDrop, expiry, hashlock]) => {
      const decoded = DESTINATION_STATUS[status] ?? "none";
      const matches =
        decoded === "none" ||
        (filler.toLowerCase() === intent.route.filler.toLowerCase() &&
          amountOut === intent.destination.amountOut &&
          gasDrop === intent.destination.gasDrop &&
          expiry === intent.timing.dstExpiry &&
          hashlock.toLowerCase() === intent.hashlock.toLowerCase());
      return { status: decoded, matches };
    });
    const finals = new Set(views.map((v) => v.status).filter((s) => s === "settled" || s === "expired"));
    const consistent = views.every((v) => v.matches) && finals.size <= 1;
    const least = views.reduce((a, v) => (PROGRESS[v.status] < PROGRESS[a] ? v.status : a), views[0]!.status);

    return { status: least, consistent, respondents: fills.length };
  }

  /** Settlement preview without the secret; every endpoint must agree on the outcome and payee. */
  async preview(intent: Intent, data: Hex): Promise<{ outcome: SettlementOutcome; payee: Address } | null> {
    const results = await Promise.allSettled(
      this.qie.map((client) =>
        client.readContract({
          address: this.endpoints.qie.executor,
          abi: destinationExecutorAbi,
          functionName: "preview",
          args: [intent, data],
        }),
      ),
    );
    const previews = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (previews.length < this.quorum) return null;
    const [outcome, payee] = previews[0]!;
    if (!previews.every(([o, p]) => o === outcome && p.toLowerCase() === payee.toLowerCase())) return null;
    const decoded = PREVIEW_OUTCOME[outcome];
    return decoded ? { outcome: decoded, payee } : null;
  }

  async times(localNow: number): Promise<{ baseTime: number; qieTime: number }> {
    const [base, ...qie] = await Promise.allSettled([
      this.source.getBlock({ blockTag: "latest" }),
      ...this.qie.map((c) => c.getBlock({ blockTag: "latest" })),
    ]);
    const qieTimes = qie.flatMap((r) => (r.status === "fulfilled" ? [Number(r.value.timestamp)] : []));
    const baseTime = base?.status === "fulfilled" ? Number(base.value.timestamp) : localNow;
    return { baseTime: Math.max(localNow, baseTime), qieTime: Math.max(localNow, ...qieTimes) };
  }

  /**
   * The source block from about `seconds` ago, from the chain's measured block time. Block counts are no proxy for time:
   * Base produces a block every 200 ms.
   */
  async sourceBlockSecondsAgo(seconds: number): Promise<bigint> {
    const latest = await this.source.getBlock({ blockTag: "latest" });
    const sample = latest.number > 1_000n ? 1_000n : latest.number;
    if (sample === 0n) return 0n;
    const earlier = await this.source.getBlock({ blockNumber: latest.number - sample });
    const perBlock = Math.max(Number(latest.timestamp - earlier.timestamp) / Number(sample), 0.01);
    const back = BigInt(Math.ceil(seconds / perBlock));
    return latest.number > back ? latest.number - back : 0n;
  }

  /**
   * Every lock a depositor has on the source escrow, found from `Locked` events by address alone. This is the recovery
   * path when local state is gone: a refund needs only the lock id, and anyone may send it once it has expired.
   */
  async locksOf(depositor: Address, fromBlock = 0n): Promise<{ id: Hex; amount: bigint; expiry: bigint; status: SourceStatus }[]> {
    const latest = await this.source.getBlockNumber();
    const windows: [bigint, bigint][] = [];
    for (let from = fromBlock; from <= latest; from += LOG_WINDOW) windows.push([from, from + LOG_WINDOW - 1n < latest ? from + LOG_WINDOW - 1n : latest]);
    const logs = [];
    for (let i = 0; i < windows.length; i += SCAN_CONCURRENCY) {
      const batch = await Promise.all(
        windows.slice(i, i + SCAN_CONCURRENCY).map(([from, to]) =>
          this.source.getContractEvents({ address: this.endpoints.source.escrow, abi: sourceEscrowAbi, eventName: "Locked", args: { depositor }, fromBlock: from, toBlock: to }),
        ),
      );
      logs.push(...batch.flat());
    }
    return Promise.all(
      logs.map(async (log) => {
        const id = log.args.id!;
        return { id, amount: log.args.amount!, expiry: log.args.expiry!, status: await this.sourceStatus(id) };
      }),
    );
  }

  /**
   * The settlement outcome, read from the receipt of one of the depositor's own claims when possible, otherwise from
   * the most recent blocks (public QIE endpoints reject log ranges wider than 10,000 blocks).
   */
  async settlementOutcome(intent: Intent, claimHashes: Hex[] = []): Promise<SettlementOutcome | null> {
    const id = intentId(intent);
    for (const hash of claimHashes) {
      try {
        const receipt = await this.qie[0]!.getTransactionReceipt({ hash });
        const logs = parseEventLogs({ abi: destinationExecutorAbi, eventName: "Settled", logs: receipt.logs });
        const settled = logs.find((l) => l.args.id.toLowerCase() === id.toLowerCase());
        if (settled) return PREVIEW_OUTCOME[settled.args.outcome] ?? null;
      } catch {
        // Not mined, or dropped: fall through to the log scan.
      }
    }
    const latest = await this.qie[0]!.getBlockNumber();
    for (let to = latest, scanned = 0n; scanned < 50_000n && to > 0n; scanned += LOG_WINDOW, to -= LOG_WINDOW) {
      const from = to > LOG_WINDOW ? to - LOG_WINDOW + 1n : 0n;
      const logs = await this.qie[0]!.getContractEvents({
        address: this.endpoints.qie.executor,
        abi: destinationExecutorAbi,
        eventName: "Settled",
        args: { id },
        fromBlock: from,
        toBlock: to,
      });
      const outcome = logs[0]?.args.outcome;
      if (outcome !== undefined) return PREVIEW_OUTCOME[outcome] ?? null;
    }
    return null;
  }
}

/**
 * Builds and signs the depositor's claim with the ephemeral claim key. Nothing here sends the secret anywhere: the gas
 * limit comes from `requiredClaimGas` (no secret needed), not from `eth_estimateGas`, which would hand the secret to an
 * RPC before the depositor has committed to revealing it.
 */
export async function signClaim(
  reader: ChainReader,
  intent: Intent,
  secret: Hex,
  claimKey: Hex,
): Promise<{ raw: Hex; hash: Hex }> {
  const account = privateKeyToAccount(claimKey);
  const qie = reader.qie[0]!;
  const executor = reader.endpoints.qie.executor;
  const [required, gasPrice, nonce] = await Promise.all([
    qie.readContract({ address: executor, abi: destinationExecutorAbi, functionName: "requiredClaimGas", args: [intent] }),
    qie.getGasPrice(),
    qie.getTransactionCount({ address: account.address, blockTag: "pending" }),
  ]);
  const raw = await account.signTransaction({
    type: "legacy",
    chainId: reader.endpoints.qie.chainId,
    to: executor,
    data: encodeFunctionData({ abi: destinationExecutorAbi, functionName: "claim", args: [intent, secret] }),
    gas: required + CLAIM_GAS_OVERHEAD,
    gasPrice,
    nonce,
    value: 0n,
  });
  return { raw, hash: keccak256(raw) };
}

/** Broadcasts a signed claim to every QIE endpoint; succeeds if at least one accepts it. */
export async function broadcast(reader: ChainReader, raw: Hex): Promise<number> {
  const results = await Promise.allSettled(
    reader.qie.map((client) => client.request({ method: "eth_sendRawTransaction", params: [raw] })),
  );
  const accepted = results.filter(
    (r) => r.status === "fulfilled" || /already known|nonce too low|known transaction/i.test(String(r.reason)),
  ).length;
  if (accepted === 0) throw new NetworkUnavailable("no QIE endpoint accepted the claim");
  return accepted;
}
