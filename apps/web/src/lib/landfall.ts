import { HttpRelayer, LandfallClient, type Session, WebStorageStore, fromJson } from "@landfall/sdk";
import type { Hex } from "viem";

import { DEPARTS, type NetworkProfile } from "../config/networks";

const clients = new Map<string, LandfallClient>();

export const sessionStore = new WebStorageStore(window.localStorage);

/**
 * One client per network and source chain. Sessions live in this browser's storage; the secret never leaves it except
 * in the claim.
 */
export function clientFor(network: NetworkProfile): LandfallClient {
  const key = `${network.key}:${network.direction}:${network.source.chainId}`;
  let client = clients.get(key);
  if (!client) {
    client = new LandfallClient({
      direction: network.direction,
      endpoints: {
        source: { chainId: network.source.chainId, rpcUrls: network.source.rpcUrls, escrow: network.source.escrow },
        qie: { chainId: network.qie.chainId, rpcUrls: network.qie.rpcUrls, executor: network.qie.executor },
      },
      usdcDomain: network.source.usdcDomain,
      qusdc: network.qie.token.address,
      qieIds: network.qieIds,
      relayer: new HttpRelayer(network.relayerUrl),
      store: sessionStore,
      // Ethereum's own gas is most of a small intent's fee there, so the ceiling is higher; the review shows every line.
      ...(network.source.key === "ethereum" || network.source.key === "sepolia" ? { maxFlatFee: 250_000n } : {}),
    });
    clients.set(key, client);
  }
  return client;
}

/** This browser's intents on a network, in both directions, newest first. */
export const sessionsOn = async (network: NetworkProfile): Promise<Session[]> => {
  const chains = [...network.sources, ...(DEPARTS[network.key]?.sources ?? [])].map((c) => c.chainId);
  return (await sessionStore.list()).filter((s) => chains.includes(Number(s.intent.route.srcChainId)) && s.signature).sort((a, b) => b.createdAt - a.createdAt);
};

/** What the relayer recorded for an intent: the transactions it and the filler sent. Informational only. */
export interface RelayerRecord {
  status: string;
  lockTx: Hex | null;
  fillTx: Hex | null;
  settleTx: Hex | null;
  redeemTx: Hex | null;
  refundTxs: Hex[];
}

export async function relayerRecord(network: NetworkProfile, id: Hex): Promise<RelayerRecord | null> {
  try {
    const response = await fetch(new URL(`/v1/intents/${id}`, network.relayerUrl));
    if (!response.ok) return null;
    return fromJson<RelayerRecord>(await response.text());
  } catch {
    return null;
  }
}

export interface RelayerHealth {
  online: boolean;
  inventory?: bigint;
  policy?: { minAmount: bigint; maxAmount: bigint; feeBps: bigint; minFee: bigint; gasDrop: bigint };
}

export async function relayerHealth(network: NetworkProfile): Promise<RelayerHealth> {
  try {
    const get = (path: string) => fetch(new URL(path, network.relayerUrl), { signal: AbortSignal.timeout(12_000) });
    const [health, config] = await Promise.all([get("/v1/health"), get("/v1/config")]);
    if (!health.ok || !config.ok) return { online: false };
    const { inventory } = fromJson<{ inventory: bigint }>(await health.text());
    const { policy } = fromJson<{ policy: NonNullable<RelayerHealth["policy"]> }>(await config.text());
    return { online: true, inventory, policy };
  } catch {
    return { online: false };
  }
}

const LOCK_PREFIX = "landfall.lock.";

/** A departure's lock is the depositor's own transaction, so only this browser knows its hash. */
export function rememberLockTx(id: Hex, hash: Hex) {
  try {
    localStorage.setItem(LOCK_PREFIX + id.toLowerCase(), hash);
  } catch {
    // The logbook links one transaction fewer; the intent itself is unaffected.
  }
}

export function lockTxOf(id: Hex): Hex | null {
  try {
    return (localStorage.getItem(LOCK_PREFIX + id.toLowerCase()) as Hex | null) ?? null;
  } catch {
    return null;
  }
}

/** When this browser first saw each stage of an intent, so the route can be replayed with real times after a reload. */
export type Logbook = Record<string, number>;

const LOG_PREFIX = "landfall.log.";

export function readLog(id: Hex): Logbook {
  try {
    return JSON.parse(localStorage.getItem(LOG_PREFIX + id.toLowerCase()) ?? "{}") as Logbook;
  } catch {
    return {};
  }
}

export function markLog(id: Hex, stage: string, at = Date.now()): Logbook {
  const log = readLog(id);
  if (log[stage]) return log;
  log[stage] = at;
  try {
    localStorage.setItem(LOG_PREFIX + id.toLowerCase(), JSON.stringify(log));
  } catch {
    // Times are a convenience; the intent itself is unaffected.
  }
  return log;
}
