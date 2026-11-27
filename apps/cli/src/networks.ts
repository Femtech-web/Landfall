import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { QIE, QIE_TESTNET, SOURCE_CHAINS, type UsdcDomain } from "@landfall/protocol";
import { type Address, fallback, http } from "viem";

export type NetworkName = "testnet" | "mainnet";

export interface Network {
  name: NetworkName;
  label: string;
  source: { chainId: number; rpcUrls: string[]; escrow: Address; explorer: string };
  qie: { chainId: number; rpcUrls: string[]; executor: Address; explorer: string };
  usdcDomain: UsdcDomain;
  qusdc: Address;
  qieIds: { free: Address; paid: Address };
  adapters: { address: Address; name: string }[];
  relayerUrl: string;
}

export const ROOT = resolve(import.meta.dirname, "../../..");

/** Everything the client needs comes from the recorded deployment, so the CLI works without Landfall's frontend. */
export function loadNetwork(name: NetworkName): Network {
  const read = (leg: string) => JSON.parse(readFileSync(join(ROOT, "deployments", name, `${leg}.json`), "utf8"));
  const source = read("source");
  const destination = read("destination");
  const testnet = name === "testnet";
  const chain = testnet ? SOURCE_CHAINS.baseSepolia : SOURCE_CHAINS.base;
  const qie = testnet ? QIE_TESTNET : QIE;
  const list = (env: string | undefined, defaults: readonly string[]) => (env ? env.split(",") : [...defaults]);
  return {
    name,
    label: testnet ? "Testnet sandbox (Base Sepolia → QIE testnet, test tokens)" : "Mainnet (Base → QIE)",
    source: {
      chainId: source.chainId,
      rpcUrls: list(process.env.SOURCE_RPC_URLS, chain.rpcUrls),
      escrow: source.sourceEscrow,
      explorer: chain.explorer,
    },
    qie: {
      chainId: destination.chainId,
      rpcUrls: list(process.env.QIE_RPC_URLS, qie.rpcUrls),
      executor: destination.destinationExecutor,
      explorer: qie.explorer,
    },
    usdcDomain: { name: chain.usdcDomainName, version: "2", chainId: source.chainId, verifyingContract: source.usdc },
    qusdc: destination.qusdc,
    qieIds: { free: destination.freeIds, paid: destination.paidIds },
    adapters: destination.adapters.map((address: Address, i: number) => ({ address, name: destination.adapterNames[i] })),
    relayerUrl: process.env.RELAYER_URL ?? `https://landfall-filler-${name}.truly-learning-app.workers.dev`,
  };
}

export const sourceTransport = (network: Network) => fallback(network.source.rpcUrls.map((url) => http(url)));
