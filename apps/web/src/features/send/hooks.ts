import { NameNotResolved, resolveQieName } from "@landfall/sdk";
import { useEffect, useState } from "react";
import { type Address, createPublicClient, erc20Abi, fallback, http } from "viem";

import type { NetworkProfile } from "../../config/networks";
import { type RelayerHealth, clientFor, relayerHealth } from "../../lib/landfall";

export function useUsdcBalance(network: NetworkProfile, account: Address | null): bigint | null {
  const [balance, setBalance] = useState<bigint | null>(null);
  useEffect(() => {
    setBalance(null);
    if (!account) return;
    const client = createPublicClient({ transport: fallback(network.source.rpcUrls.map((u) => http(u))) });
    let stopped = false;
    const read = async () => {
      try {
        const value = await client.readContract({ address: network.source.usdc, abi: erc20Abi, functionName: "balanceOf", args: [account] });
        if (!stopped) setBalance(value);
      } catch {
        // Keep the last known balance.
      }
    };
    void read();
    const timer = setInterval(read, 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [network, account]);
  return balance;
}

export type Resolution = { state: "idle" } | { state: "resolving" } | { state: "resolved"; address: Address } | { state: "unknown" } | { state: "unavailable" };

export const normalizeName = (name: string) => name.trim().toLowerCase();

/** Resolves a QIE ID as the executor will (every endpoint must agree), debounced while typing. */
export function useQieName(network: NetworkProfile, name: string): Resolution {
  const [resolution, setResolution] = useState<Resolution>({ state: "idle" });
  useEffect(() => {
    const n = normalizeName(name);
    if (!n.includes(".") || n.endsWith(".")) {
      setResolution({ state: "idle" });
      return;
    }
    setResolution({ state: "resolving" });
    let stopped = false;
    const timer = setTimeout(async () => {
      try {
        const address = await resolveQieName(clientFor(network).chains.qie, network.qieIds, n);
        if (!stopped) setResolution({ state: "resolved", address });
      } catch (error) {
        if (!stopped) setResolution({ state: error instanceof NameNotResolved ? "unknown" : "unavailable" });
      }
    }, 400);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [network, name]);
  return resolution;
}

export function useRelayer(network: NetworkProfile): RelayerHealth | null {
  const [health, setHealth] = useState<RelayerHealth | null>(null);
  useEffect(() => {
    let stopped = false;
    let misses = 0;
    const read = async () => {
      const value = await relayerHealth(network);
      if (stopped) return;
      misses = value.online ? 0 : misses + 1;
      // One slow check after a good one is a stalled public RPC, not an outage; two in a row are shown as offline.
      setHealth((previous) => (misses === 1 && previous?.online ? previous : value));
    };
    setHealth(null);
    void read();
    const timer = setInterval(read, 20_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [network]);
  return health;
}
