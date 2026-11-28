import {
  type Account,
  type Chain,
  type PublicClient,
  type Transport,
  type WalletClient,
  createPublicClient,
  createWalletClient,
  defineChain,
  fallback,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum, arbitrumSepolia, base, baseSepolia, mainnet, optimism, optimismSepolia, sepolia } from "viem/chains";
import { qieHttp, sourceChainById } from "@landfall/protocol";

import { type Keys, type NetworkConfig, type SourceConfig, sourcesOf } from "./config.js";

export type Wallet = WalletClient<Transport, Chain, Account>;

export interface SourceClients {
  public: PublicClient;
  operator: Wallet;
}

export interface Clients {
  /** The primary source chain's clients. */
  source: SourceClients;
  /** Every source chain's clients, by chain id. Absent means the primary only. */
  sources?: Map<number, SourceClients>;
  destination: { public: PublicClient; publics: PublicClient[]; filler: Wallet; operator: Wallet };
}

// viem's own definitions carry chain formatters: OP-stack receipts report their L1 data fee (l1Fee) as a bigint.
const VIEM_CHAINS: Chain[] = [base, baseSepolia, mainnet, sepolia, arbitrum, arbitrumSepolia, optimism, optimismSepolia];

function sourceChain(source: SourceConfig): Chain {
  const known = VIEM_CHAINS.find((c) => c.id === source.chainId);
  if (known) return known;
  return defineChain({
    id: source.chainId,
    name: sourceChainById(source.chainId)?.name ?? "local source",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: source.rpcUrls } },
  });
}

/** QIE, or for a departure Base, with viem's own definition (and so its receipt formatter) where there is one. */
function destinationChain(config: NetworkConfig): Chain {
  const known = VIEM_CHAINS.find((c) => c.id === config.destination.chainId);
  if (known) return known;
  return defineChain({
    id: config.destination.chainId,
    name: config.destination.chainId === 1990 ? "QIE" : config.destination.chainId === 1983 ? "QIE Testnet" : "local QIE",
    nativeCurrency: { name: "QIE", symbol: "QIE", decimals: 18 },
    rpcUrls: { default: { http: config.destination.rpcUrls } },
  });
}

/** Block numbers must never be cached: the event scanners would otherwise re-read a stale range and miss reveals. */
export function connect(config: NetworkConfig, keys: Keys): Clients {
  const dst = destinationChain(config);
  const dstTransport = fallback(config.destination.rpcUrls.map((url) => qieHttp(url, { retryCount: 2 })));
  const sources = new Map<number, SourceClients>();
  for (const source of sourcesOf(config)) {
    const chain = sourceChain(source);
    // A departing intent's source is QIE, which needs the same guard as QIE as a destination.
    const rpc = config.direction === "depart" ? qieHttp : http;
    // Public endpoints that answer quickly from one network can stall from another (Cloudflare's, on 2026-11-28), so
    // a stalled endpoint is given up on sooner. The Worker's own endpoint order is set per chain (RPC_URLS_<id>).
    // No retries: a rate-limited endpoint answers 429 at once, and retrying it only adds to the count. The next
    // endpoint is tried instead.
    const transport = fallback(source.rpcUrls.map((url) => rpc(url, { retryCount: 0, timeout: 6_000 })));
    sources.set(source.chainId, {
      public: createPublicClient({ chain, transport, cacheTime: 0 }) as PublicClient,
      operator: createWalletClient({ account: privateKeyToAccount(keys.operator), chain, transport }),
    });
  }
  return {
    source: sources.get(config.source.chainId)!,
    sources,
    destination: {
      public: createPublicClient({ chain: dst, transport: dstTransport, cacheTime: 0 }) as PublicClient,
      publics: config.destination.rpcUrls.map((url) => createPublicClient({ chain: dst, transport: qieHttp(url), cacheTime: 0 }) as PublicClient),
      filler: createWalletClient({ account: privateKeyToAccount(keys.filler), chain: dst, transport: dstTransport }),
      operator: createWalletClient({ account: privateKeyToAccount(keys.operator), chain: dst, transport: dstTransport }),
    },
  };
}
