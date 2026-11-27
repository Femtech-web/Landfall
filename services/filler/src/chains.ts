import {
  type Account,
  type Chain,
  MethodNotFoundRpcError,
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

/**
 * QIE nodes implement eth_fillTransaction but fill `gas` with the intrinsic cost only, without executing the call, so
 * every write prepared through it runs out of gas. Refusing the method makes viem fall back to eth_estimateGas.
 */
function qieHttp(url: string, options?: Parameters<typeof http>[1]): Transport {
  const inner = http(url, options);
  return (config) => {
    const transport = inner(config);
    return {
      ...transport,
      async request(args: { method: string; params?: unknown }) {
        if (args.method === "eth_fillTransaction") {
          throw new MethodNotFoundRpcError(new Error("eth_fillTransaction is not available: QIE returns intrinsic gas only"));
        }
        return transport.request(args as Parameters<typeof transport.request>[0]);
      },
    } as ReturnType<Transport>;
  };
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
