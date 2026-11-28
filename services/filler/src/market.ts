import { QIE, SOURCE_CHAINS, sourceChainById } from "@landfall/protocol";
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
  /** Ethereum mainnet gas price (wei): the rebalancing route's leg through QIE's Ethereum bridge. */
  ethereumGasPrice: bigint;
  /** Further source chains' execution gas price and L1 data fee bound (wei), by mainnet chain id. */
  sources?: Record<number, SourceGas>;
  /** Unix seconds of the reading. */
  at: number;
  /** Sources that failed on this reading and were replaced by a recent value or a conservative stand-in. */
  degraded: string[];
}

export interface SourceGas {
  gasPrice: bigint;
  l1Fee: { lock: bigint; redeem: bigint };
}

export interface MarketSource {
  read(): Promise<Market>;
}

type Reading = Omit<Market, "at" | "degraded">;

/** One reader per input, so each can fail, be replaced and be tested on its own. */
export interface MarketReaders {
  ethUsd(): Promise<number>;
  qieUsd(): Promise<number>;
  baseGasPrice(): Promise<bigint>;
  baseL1Fee(unsignedTxBytes: bigint): Promise<bigint>;
  qieGasPrice(): Promise<bigint>;
  ethereumGasPrice(): Promise<bigint>;
  /** A further source chain's gas, priced at the moment (a lock cannot wait for a cheaper block). */
  sourceGas(chainId: number): Promise<SourceGas>;
}

/** Conservative stand-ins, used only when a live source fails: they overstate costs, so a quote never loses money. */
export const FALLBACK: Reading = {
  ethUsd: 6_000,
  qieUsd: 1,
  baseGasPrice: 100_000_000n,
  baseL1Fee: { lock: 10_000_000_000_000n, redeem: 1_000_000_000_000n },
  qieGasPrice: 10_000_000_000n,
  ethereumGasPrice: 50_000_000_000n,
};

/** Conservative stand-in for a further source chain's gas when its reading fails. */
const FALLBACK_SOURCE: Record<number, SourceGas> = {
  1: { gasPrice: 50_000_000_000n, l1Fee: { lock: 0n, redeem: 0n } },
  42161: { gasPrice: 100_000_000n, l1Fee: { lock: 20_000_000_000_000n, redeem: 2_000_000_000_000n } },
  10: { gasPrice: 100_000_000n, l1Fee: { lock: 10_000_000_000_000n, redeem: 1_000_000_000_000n } },
};

const CHAINLINK_ETH_USD_BASE = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70";
const GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F";
const chainlinkAbi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
const oracleAbi = parseAbi(["function getL1FeeUpperBound(uint256 unsignedTxSize) view returns (uint256)"]);
/** Arbitrum's ArbGasInfo precompile: its second value is the wei charged per byte of calldata posted to L1. */
const ARB_GAS_INFO = "0x000000000000000000000000000000000000006C";
const arbGasInfoAbi = parseAbi(["function getPricesInWei() view returns (uint256, uint256, uint256, uint256, uint256, uint256)"]);
/** Unsigned transaction sizes (bytes): a lock carries the whole intent and the signature. */
const TX_BYTES = { lock: 1_700n, redeem: 150n };
/** Chainlink's ETH/USD heartbeat on Base is 20 minutes; an answer older than this is treated as a failed read. */
export const CHAINLINK_MAX_AGE = 2 * 3600;

/** Public mainnet readers: Chainlink ETH/USD on Base, QIE/USD from MEXC then CoinGecko, and each chain's gas price. */
export function liveReaders(now: () => number = () => Date.now()): MarketReaders {
  // A stalled endpoint is given up on quickly: some public endpoints stall for Cloudflare's network (2026-11-28).
  const client = (urls: readonly string[]) =>
    createPublicClient({ transport: fallback(urls.map((u) => http(u, { retryCount: 0, timeout: 6_000 }))), cacheTime: 0 }) as PublicClient;
  // Providers mixed per chain, so one provider's rate limiter cannot take a chain's prices out (2026-11-28).
  const PREFERRED: Record<number, readonly string[]> = {
    1: ["https://ethereum-rpc.publicnode.com", "https://1rpc.io/eth", "https://eth.drpc.org"],
    10: ["https://optimism-rpc.publicnode.com", "https://1rpc.io/op", "https://optimism.drpc.org"],
    42161: ["https://arbitrum-one-rpc.publicnode.com", "https://1rpc.io/arb", "https://arb1.arbitrum.io/rpc"],
    8453: ["https://mainnet.base.org", "https://1rpc.io/base", "https://base-rpc.publicnode.com"],
  };
  const base = client(PREFERRED[8453]!);
  const qie = client(QIE.rpcUrls);
  const ethereum = client(PREFERRED[1]!);
  const json = async (url: string, read: (body: Record<string, any>) => unknown) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const price = Number(read((await response.json()) as Record<string, any>));
    if (!Number.isFinite(price) || price <= 0) throw new Error(`${url}: no price`);
    return price;
  };
  return {
    async ethUsd() {
      const [, answer, , updatedAt] = await base.readContract({ address: CHAINLINK_ETH_USD_BASE, abi: chainlinkAbi, functionName: "latestRoundData" });
      if (answer <= 0n || Number(updatedAt) < now() / 1000 - CHAINLINK_MAX_AGE) throw new Error("Chainlink ETH/USD is stale");
      return Number(answer) / 1e8;
    },
    async qieUsd() {
      try {
        return await json("https://api.mexc.com/api/v3/ticker/price?symbol=QIEUSDT", (b) => b.price);
      } catch {
        return json("https://api.coingecko.com/api/v3/simple/price?ids=qie&vs_currencies=usd", (b) => b.qie?.usd);
      }
    },
    baseGasPrice: () => base.getGasPrice(),
    baseL1Fee: (bytes) => base.readContract({ address: GAS_PRICE_ORACLE, abi: oracleAbi, functionName: "getL1FeeUpperBound", args: [bytes] }),
    qieGasPrice: () => qie.getGasPrice(),
    // The filler chooses when to rebalance and waits out spikes (ops --max-eth-base-fee), so a cycle is priced at the
    // 25th percentile base fee of the last ~3.4 hours (1,024 blocks), not at the moment's price. Measured 2026-11-27:
    // 0.049 → 2.1 gwei within an hour, and an hour-median priced inside that spike charged 2.6% for rebalancing.
    async ethereumGasPrice() {
      const history = await ethereum.getFeeHistory({ blockCount: 1024, rewardPercentiles: [] });
      const fees = [...history.baseFeePerGas].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      return fees[Math.floor(fees.length / 4)]!;
    },
    async sourceGas(chainId) {
      const chain = sourceChainById(chainId);
      if (!chain) throw new Error(`unknown source chain ${chainId}`);
      const c = client(PREFERRED[chainId] ?? chain.rpcUrls);
      const gasPrice = await c.getGasPrice();
      if (chain.l1Fee === "op-stack") {
        const [lock, redeem] = await Promise.all(
          [TX_BYTES.lock, TX_BYTES.redeem].map((bytes) => c.readContract({ address: GAS_PRICE_ORACLE, abi: oracleAbi, functionName: "getL1FeeUpperBound", args: [bytes] })),
        );
        return { gasPrice, l1Fee: { lock: lock!, redeem: redeem! } };
      }
      if (chain.l1Fee === "arbitrum") {
        const [perL2Tx, perL1Byte] = await c.readContract({ address: ARB_GAS_INFO, abi: arbGasInfoAbi, functionName: "getPricesInWei" });
        return { gasPrice, l1Fee: { lock: perL2Tx + perL1Byte * TX_BYTES.lock, redeem: perL2Tx + perL1Byte * TX_BYTES.redeem } };
      }
      return { gasPrice, l1Fee: { lock: 0n, redeem: 0n } };
    },
  };
}

/**
 * Mainnet market data, cached for `ttlMs`. A failed source falls back to its last good value while that is younger
 * than `staleMs`, then to the conservative FALLBACK, and the reading names it in `degraded`.
 */
export class LiveMarket implements MarketSource {
  private cached: Market | null = null;
  private inflight: Promise<Market> | null = null;
  private lastGood: Partial<Record<keyof Reading, { value: unknown; at: number }>> = {};
  private lastSource = new Map<number, { value: SourceGas; at: number }>();
  private readonly readers: MarketReaders;
  private readonly now: () => number;

  constructor(
    private readonly options: {
      ttlMs?: number;
      /**
       * While one caller refreshes a reading past `ttlMs`, others are answered at once from it if it is younger than
       * this. A full refresh reads ~1,024 blocks of Ethereum fee history and took up to 8 s.
       */
      serveStaleMs?: number;
      /** A refresh still unsettled after this is abandoned, and the last reading is used. Default 20 s. */
      refreshTimeoutMs?: number;
      staleMs?: number;
      readers?: MarketReaders;
      /** Further source chains to price, by mainnet chain id (Base is always read). */
      sourceChains?: number[];
      now?: () => number;
      log?: (event: string, data: Record<string, unknown>) => void;
    } = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.readers = options.readers ?? liveReaders(this.now);
  }

  async read(): Promise<Market> {
    const age = this.cached ? this.now() - this.cached.at * 1000 : Number.POSITIVE_INFINITY;
    if (age < (this.options.ttlMs ?? 60_000)) return this.cached!;
    // The caller that starts a refresh always waits for it: a Worker cancels the I/O of a request that has already
    // answered, and a refresh left running that way never settled, stalling every later read (mainnet, 2026-11-27).
    if (this.inflight && age < (this.options.serveStaleMs ?? 0)) return this.cached!;
    this.inflight ??= this.timed(this.refresh()).finally(() => {
      this.inflight = null;
    });
    try {
      return await this.inflight;
    } catch (error) {
      if (this.cached) return this.cached;
      throw error;
    }
  }

  private timed(refresh: Promise<Market>): Promise<Market> {
    const limit = this.options.refreshTimeoutMs ?? 20_000;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`market refresh unsettled after ${limit} ms`)), limit);
      refresh.then(
        (market) => {
          clearTimeout(timer);
          resolve(market);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  private async refresh(): Promise<Market> {
    const r = this.readers;
    const ids = this.options.sourceChains ?? [];
    const sourceReadings = Promise.allSettled(ids.map((id) => r.sourceGas(id)));
    const [ethUsd, qieUsd, baseGasPrice, lockL1, redeemL1, qieGasPrice, ethereumGasPrice] = await Promise.allSettled([
      r.ethUsd(),
      r.qieUsd(),
      r.baseGasPrice(),
      r.baseL1Fee(TX_BYTES.lock),
      r.baseL1Fee(TX_BYTES.redeem),
      r.qieGasPrice(),
      r.ethereumGasPrice(),
    ]);
    const degraded: string[] = [];
    const pick = <K extends keyof Reading>(key: K, result: PromiseSettledResult<Reading[K]>): Reading[K] => {
      const now = this.now();
      if (result.status === "fulfilled") {
        this.lastGood[key] = { value: result.value, at: now };
        return result.value;
      }
      degraded.push(key);
      this.options.log?.("market.sourceFailed", { source: key, error: String(result.reason).split("\n")[0] });
      const previous = this.lastGood[key];
      return previous && now - previous.at < (this.options.staleMs ?? 30 * 60_000) ? (previous.value as Reading[K]) : FALLBACK[key];
    };
    const both = <T>(a: PromiseSettledResult<T>, b: PromiseSettledResult<T>): PromiseSettledResult<[T, T]> =>
      a.status === "fulfilled" && b.status === "fulfilled" ? { status: "fulfilled", value: [a.value, b.value] } : { status: "rejected", reason: a.status === "rejected" ? a.reason : (b as PromiseRejectedResult).reason };
    const l1 = both(lockL1, redeemL1);
    const reading: Reading = {
      ethUsd: pick("ethUsd", ethUsd),
      qieUsd: pick("qieUsd", qieUsd),
      baseGasPrice: pick("baseGasPrice", baseGasPrice),
      baseL1Fee: pick("baseL1Fee", l1.status === "fulfilled" ? { status: "fulfilled", value: { lock: l1.value[0], redeem: l1.value[1] } } : l1),
      qieGasPrice: pick("qieGasPrice", qieGasPrice),
      ethereumGasPrice: pick("ethereumGasPrice", ethereumGasPrice),
    };
    if (ids.length > 0) {
      const settled = await sourceReadings;
      const now = this.now();
      reading.sources = {};
      ids.forEach((id, i) => {
        const result = settled[i]!;
        if (result.status === "fulfilled") {
          this.lastSource.set(id, { value: result.value, at: now });
          reading.sources![id] = result.value;
          return;
        }
        degraded.push(`sourceGas:${id}`);
        this.options.log?.("market.sourceFailed", { source: `sourceGas:${id}`, error: String(result.reason).split("\n")[0] });
        const previous = this.lastSource.get(id);
        reading.sources![id] = previous && now - previous.at < (this.options.staleMs ?? 30 * 60_000) ? previous.value : (FALLBACK_SOURCE[id] ?? FALLBACK_SOURCE[1]!);
      });
    }
    this.cached = { ...reading, at: Math.floor(this.now() / 1000), degraded };
    return this.cached;
  }
}

/** A fixed market, for tests and for reproducing a quote. */
export class FixedMarket implements MarketSource {
  constructor(private readonly reading: Reading) {}

  async read(): Promise<Market> {
    return { ...this.reading, at: Math.floor(Date.now() / 1000), degraded: [] };
  }
}
