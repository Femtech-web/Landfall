import { HttpRelayer, LandfallClient, type Session, WebStorageStore, fromJson } from "@landfall/sdk";
import type { Hex } from "viem";

import type { NetworkKey, NetworkProfile } from "../config/networks";

const clients = new Map<NetworkKey, LandfallClient>();

export const sessionStore = new WebStorageStore(window.localStorage);

/** One client per network. Sessions live in this browser's storage; the secret never leaves it except in the claim. */
export function clientFor(network: NetworkProfile): LandfallClient {
  let client = clients.get(network.key);
  if (!client) {
    client = new LandfallClient({
      endpoints: {
        source: { chainId: network.source.chainId, rpcUrls: network.source.rpcUrls, escrow: network.source.escrow },
        qie: { chainId: network.qie.chainId, rpcUrls: network.qie.rpcUrls, executor: network.qie.executor },
      },
      usdcDomain: network.source.usdcDomain,
      qusdc: network.qie.token.address,
      qieIds: network.qieIds,
      relayer: new HttpRelayer(network.relayerUrl),
      store: sessionStore,
    });
    clients.set(network.key, client);
  }
  return client;
}

export const sessionsOn = async (network: NetworkProfile): Promise<Session[]> =>
  (await sessionStore.list())
    .filter((s) => Number(s.intent.route.srcChainId) === network.source.chainId && s.signature)
    .sort((a, b) => b.createdAt - a.createdAt);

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
    const get = (path: string) => fetch(new URL(path, network.relayerUrl), { signal: AbortSignal.timeout(6_000) });
    const [health, config] = await Promise.all([get("/v1/health"), get("/v1/config")]);
    if (!health.ok || !config.ok) return { online: false };
    const { inventory } = fromJson<{ inventory: bigint }>(await health.text());
    const { policy } = fromJson<{ policy: NonNullable<RelayerHealth["policy"]> }>(await config.text());
    return { online: true, inventory, policy };
  } catch {
    return { online: false };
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
