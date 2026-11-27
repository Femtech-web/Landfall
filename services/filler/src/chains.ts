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
import { base, baseSepolia } from "viem/chains";

import { qieHttp } from "@landfall/protocol";

import type { Keys, NetworkConfig } from "./config.js";

export type Wallet = WalletClient<Transport, Chain, Account>;

export interface Clients {
  source: { public: PublicClient; operator: Wallet };
  destination: { public: PublicClient; publics: PublicClient[]; filler: Wallet; operator: Wallet };
}

function sourceChain(config: NetworkConfig): Chain {
  if (config.source.chainId === base.id) return base;
  if (config.source.chainId === baseSepolia.id) return baseSepolia;
  return defineChain({
    id: config.source.chainId,
    name: "local source",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: config.source.rpcUrls } },
  });
}

function qieChain(config: NetworkConfig): Chain {
  return defineChain({
    id: config.destination.chainId,
    name: config.destination.chainId === 1990 ? "QIE" : config.destination.chainId === 1983 ? "QIE Testnet" : "local QIE",
    nativeCurrency: { name: "QIE", symbol: "QIE", decimals: 18 },
    rpcUrls: { default: { http: config.destination.rpcUrls } },
  });
}

/** Block numbers must never be cached: the event scanners would otherwise re-read a stale range and miss reveals. */
export function connect(config: NetworkConfig, keys: Keys): Clients {
  const src = sourceChain(config);
  const dst = qieChain(config);
  const srcTransport = fallback(config.source.rpcUrls.map((url) => http(url, { retryCount: 2 })));
  const dstTransport = fallback(config.destination.rpcUrls.map((url) => qieHttp(url, { retryCount: 2 })));
  return {
    source: {
      public: createPublicClient({ chain: src, transport: srcTransport, cacheTime: 0 }) as PublicClient,
      operator: createWalletClient({ account: privateKeyToAccount(keys.operator), chain: src, transport: srcTransport }),
    },
    destination: {
      public: createPublicClient({ chain: dst, transport: dstTransport, cacheTime: 0 }) as PublicClient,
      publics: config.destination.rpcUrls.map((url) => createPublicClient({ chain: dst, transport: qieHttp(url), cacheTime: 0 }) as PublicClient),
      filler: createWalletClient({ account: privateKeyToAccount(keys.filler), chain: dst, transport: dstTransport }),
      operator: createWalletClient({ account: privateKeyToAccount(keys.operator), chain: dst, transport: dstTransport }),
    },
  };
}
