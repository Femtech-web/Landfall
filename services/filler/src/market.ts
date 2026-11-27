import { QIE, SOURCE_CHAINS } from "@landfall/protocol";
import { type PublicClient, createPublicClient, fallback, http, parseAbi } from "viem";

/** What a quote's costs are priced from. Always mainnet conditions, so sandbox quotes show what mainnet would charge. */
export interface Market {
  ethUsd: number;
  qieUsd: number;
  /** Base mainnet execution gas price (wei). */
  baseGasPrice: bigint;
  /** Base's L1 data fee upper bound (wei) for a lock and for a redemption. */
  baseL1Fee: { lock: bigint; redeem: bigint };
  /** QIE mainnet gas price (wei). */
  qieGasPrice: bigint;
  /** Unix seconds of the reading. */
  at: number;
  /** True when a source failed and a stand-in was used for it. */
  degraded: boolean;
}

export interface MarketSource {
  read(): Promise<Market>;
}

/** Conservative stand-ins, used only when a live source fails: they overstate costs, so a quote never loses money. */
export const FALLBACK = {
  ethUsd: 6_000,
  qieUsd: 1,
  baseGasPrice: 100_000_000n,
  baseL1Fee: { lock: 10_000_000_000_000n, redeem: 1_000_000_000_000n },
  qieGasPrice: 10_000_000_000n,
} as const;

const CHAINLINK_ETH_USD_BASE = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70";
const GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F";
const chainlinkAbi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
const oracleAbi = parseAbi(["function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)"]);
/** Unsigned transaction sizes (bytes): a lock carries the whole intent and the signature. */
const TX_BYTES = { lock: 1_700n, redeem: 150n };
const CHAINLINK_MAX_AGE = 2 * 3600;

type Reading = Omit<Market, "at" | "degraded">;

/**
 * Live mainnet market data from public sources: Chainlink ETH/USD on Base, QIE/USD from MEXC then CoinGecko, and both
 * chains' gas prices. Cached for `ttlMs`. A failed source falls back to its last good value for `staleMs`, then to
 * the conservative FALLBACK.
 */
export class LiveMarket implements MarketSource {
  private readonly base: PublicClient;
  private readonly qie: PublicClient;
  private cached: Market | null = null;
  private inflight: Promise<Market> | null = null;
  private lastGood: { reading: Reading; at: number } | null = null;

  constructor(
    private readonly options: { ttlMs?: number; staleMs?: number; log?: (event: string, data: Record<string, unknown>) => void } = {},
  ) {
    this.base = createPublicClient({ transport: fallback(SOURCE_CHAINS.base.rpcUrls.map((u) => http(u))), cacheTime: 0 }) as PublicClient;
    this.qie = createPublicClient({ transport: fallback(QIE.rpcUrls.map((u) => http(u))), cacheTime: 0 }) as PublicClient;
  }

  async read(): Promise<Market> {
    if (this.cached && Date.now() - this.cached.at * 1000 < (this.options.ttlMs ?? 60_000)) return this.cached;
    this.inflight ??= this.refresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async refresh(): Promise<Market> {
    const [ethUsd, qieUsd, baseGasPrice, lockL1, redeemL1, qieGasPrice] = await Promise.allSettled([
      this.ethUsd(),
      this.qieUsd(),
      this.base.getGasPrice(),
      this.base.readContract({ address: GAS_PRICE_ORACLE, abi: oracleAbi, functionName: "getL1FeeUpperBound", args: [TX_BYTES.lock] }),
      this.base.readContract({ address: GAS_PRICE_ORACLE, abi: oracleAbi, functionName: "getL1FeeUpperBound", args: [TX_BYTES.redeem] }),
      this.qie.getGasPrice(),
    ]);
    const recent = this.lastGood && Date.now() - this.lastGood.at < (this.options.staleMs ?? 30 * 60_000) ? this.lastGood.reading : null;
    let degraded = false;
    const pick = <T>(result: PromiseSettledResult<T>, source: string, previous: T | undefined, standIn: T): T => {
      if (result.status === "fulfilled") return result.value;
      degraded = true;
      this.options.log?.("market.sourceFailed", { source, error: String(result.reason).split("\n")[0] });
      return previous ?? standIn;
    };
    const reading: Reading = {
      ethUsd: pick(ethUsd, "ethUsd", recent?.ethUsd, FALLBACK.ethUsd),
      qieUsd: pick(qieUsd, "qieUsd", recent?.qieUsd, FALLBACK.qieUsd),
      baseGasPrice: pick(baseGasPrice, "baseGasPrice", recent?.baseGasPrice, FALLBACK.baseGasPrice),
      baseL1Fee: {
        lock: pick(lockL1, "baseL1Fee", recent?.baseL1Fee.lock, FALLBACK.baseL1Fee.lock),
        redeem: pick(redeemL1, "baseL1Fee", recent?.baseL1Fee.redeem, FALLBACK.baseL1Fee.redeem),
      },
      qieGasPrice: pick(qieGasPrice, "qieGasPrice", recent?.qieGasPrice, FALLBACK.qieGasPrice),
    };
    if (!degraded) this.lastGood = { reading, at: Date.now() };
    this.cached = { ...reading, at: Math.floor(Date.now() / 1000), degraded };
    return this.cached;
  }

  private async ethUsd(): Promise<number> {
    const [, answer, , updatedAt] = await this.base.readContract({ address: CHAINLINK_ETH_USD_BASE, abi: chainlinkAbi, functionName: "latestRoundData" });
    if (answer <= 0n || Number(updatedAt) < Date.now() / 1000 - CHAINLINK_MAX_AGE) throw new Error("Chainlink ETH/USD is stale");
    return Number(answer) / 1e8;
  }

  private async qieUsd(): Promise<number> {
    const get = async (url: string, read: (body: Record<string, any>) => unknown) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      const price = Number(read((await response.json()) as Record<string, any>));
      if (!Number.isFinite(price) || price <= 0) throw new Error(`${url}: no price`);
      return price;
    };
    try {
      return await get("https://api.mexc.com/api/v3/ticker/price?symbol=QIEUSDT", (b) => b.price);
    } catch {
      return get("https://api.coingecko.com/api/v3/simple/price?ids=qie&vs_currencies=usd", (b) => b.qie?.usd);
    }
  }
}

/** A fixed market, for tests and for reproducing a quote. */
export class FixedMarket implements MarketSource {
  constructor(private readonly reading: Reading) {}

  async read(): Promise<Market> {
    return { ...this.reading, at: Math.floor(Date.now() / 1000), degraded: false };
  }
}
