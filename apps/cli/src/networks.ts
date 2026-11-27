import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { QIE, QIE_TESTNET, SOURCE_CHAINS, type SourceChainKey, type UsdcDomain, sourceChainById } from "@landfall/protocol";
import { type Address, fallback, http } from "viem";

export type NetworkName = "testnet" | "mainnet";

export interface Network {
  name: NetworkName;
  /** "depart" leaves QIE: the source is QIE (QUSDC) and the destination ("qie" below) is Base (USDC). */
  direction?: "arrive" | "depart";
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

/**
 * Everything the client needs comes from the recorded deployment, so the CLI works without Landfall's frontend.
 * `sourceChain` picks the chain the USDC leaves from (a key such as "ethereum", or a chain id); Base by default.
 */
export function loadNetwork(name: NetworkName, sourceChain?: SourceChainKey | number | bigint): Network {
  const read = (leg: string) => JSON.parse(readFileSync(join(ROOT, "deployments", name, `${leg}.json`), "utf8"));
  const testnet = name === "testnet";
  const primary: SourceChainKey = testnet ? "baseSepolia" : "base";
  const key = sourceChain === undefined ? primary : typeof sourceChain === "string" ? sourceChain : sourceChainById(sourceChain)?.key;
  if (!key || !(key in SOURCE_CHAINS)) throw new Error(`unknown source chain ${String(sourceChain)}`);
  const chain = SOURCE_CHAINS[key];
  if (chain.network !== name) throw new Error(`${chain.name} is not a ${name} source chain`);
  if (key !== primary && !existsSync(join(ROOT, "deployments", name, "sources", `${key}.json`))) {
    throw new Error(`Landfall has no escrow on ${chain.name} yet: scripts/deploy/deploy-source.sh ${name} ${key}`);
  }
  const source = key === primary ? read("source") : read(`sources/${key}`);
  const destination = read("destination");
  const qie = testnet ? QIE_TESTNET : QIE;
  const list = (env: string | undefined, defaults: readonly string[]) => (env ? env.split(",") : [...defaults]);
  return {
    name,
    label: testnet ? `Testnet sandbox (${chain.name} → QIE testnet, test tokens)` : `Mainnet (${chain.name} → QIE)`,
    source: {
      chainId: source.chainId,
      rpcUrls: list(key === primary ? process.env.SOURCE_RPC_URLS : process.env[`RPC_URLS_${chain.chainId}`], chain.rpcUrls),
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

/**
 * The reverse route, QUSDC on QIE out to USDC on Base, from deployments/<network>/depart/. The destination executor
 * resolves no names and allows no adapters, so a departing intent is always an Arrive.
 */
export function loadDepartNetwork(name: NetworkName): Network {
  const read = (leg: string) => JSON.parse(readFileSync(join(ROOT, "deployments", name, "depart", `${leg}.json`), "utf8"));
  if (!existsSync(join(ROOT, "deployments", name, "depart", "source.json"))) throw new Error(`the reverse route is not deployed on ${name} yet: scripts/deploy/deploy-depart.sh ${name}`);
  const testnet = name === "testnet";
  const qie = testnet ? QIE_TESTNET : QIE;
  const base = testnet ? SOURCE_CHAINS.baseSepolia : SOURCE_CHAINS.base;
  const source = read("source");
  const destination = read("destination");
  const list = (env: string | undefined, defaults: readonly string[]) => (env ? env.split(",") : [...defaults]);
  return {
    name,
    direction: "depart",
    label: testnet ? `Testnet sandbox (QIE testnet → ${base.name}, test tokens)` : `Mainnet (QIE → ${base.name})`,
    source: { chainId: source.chainId, rpcUrls: list(process.env.QIE_RPC_URLS, qie.rpcUrls), escrow: source.sourceEscrow, explorer: qie.explorer },
    qie: { chainId: destination.chainId, rpcUrls: list(process.env[`RPC_URLS_${base.chainId}`], base.rpcUrls), executor: destination.destinationExecutor, explorer: base.explorer },
    // QUSDC has no EIP-3009, so this domain is never signed; the depositor locks with approve + lock.
    usdcDomain: { name: "QUSDC", version: "2", chainId: source.chainId, verifyingContract: source.usdc },
    qusdc: destination.qusdc,
    qieIds: { free: destination.noNames, paid: destination.noNames },
    adapters: [],
    relayerUrl: process.env.RELAYER_URL ?? `https://landfall-filler-${name}-depart.truly-learning-app.workers.dev`,
  };
}

export const sourceTransport = (network: Network) => fallback(network.source.rpcUrls.map((url) => http(url)));
