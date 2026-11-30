// The published @uselandfall/sdk: the depositor-side client, the protocol it speaks, and Landfall's deployed addresses.
import { QIE, QIE_TESTNET, SOURCE_CHAINS, type SourceChainKey } from "@landfall/protocol";
import type { Address } from "viem";

import { DEPLOYMENTS } from "./generated/deployments.js";

export * from "../src/index.js";
export * from "@landfall/protocol";
export { DEPLOYMENTS };

export type LandfallNetwork = keyof typeof DEPLOYMENTS;

/**
 * Everything `new LandfallClient(...)` needs for one of Landfall's hosted deployments, except the store:
 *   const { relayerUrl, ...config } = hostedConfig("mainnet", "base");
 *   const client = new LandfallClient({ ...config, relayer: new HttpRelayer(relayerUrl), store: new WebStorageStore(localStorage) });
 */
export function hostedConfig(network: LandfallNetwork, source?: SourceChainKey) {
  const d = DEPLOYMENTS[network];
  const key = source ?? (network === "mainnet" ? "base" : "baseSepolia");
  const s = (d.sources as Partial<Record<SourceChainKey, { chainId: number; escrow: Address; usdc: Address }>>)[key];
  if (!s) throw new Error(`Landfall has no escrow on ${key} (${network}); deployed: ${Object.keys(d.sources).join(", ")}`);
  const chain = SOURCE_CHAINS[key];
  const qie = network === "mainnet" ? QIE : QIE_TESTNET;
  return {
    endpoints: {
      source: { chainId: s.chainId, rpcUrls: [...chain.rpcUrls], escrow: s.escrow },
      qie: { chainId: qie.chainId, rpcUrls: [...qie.rpcUrls], executor: d.qie.executor },
    },
    usdcDomain: { name: chain.usdcDomainName, version: "2", chainId: s.chainId, verifyingContract: s.usdc },
    qusdc: d.qie.qusdc,
    qieIds: { free: d.qie.freeIds, paid: d.qie.paidIds },
    relayerUrl: d.relayer,
  };
}
