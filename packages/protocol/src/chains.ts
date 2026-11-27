import type { Address } from "viem";

import type { UsdcDomain } from "./authorization.js";

/** How a source chain charges for posting its data to Ethereum, which the filler prices into locks and redemptions. */
export type L1Fee = "op-stack" | "arbitrum" | "none";

export interface SourceChain {
  chainId: number;
  name: string;
  network: "mainnet" | "testnet";
  usdc: Address;
  /** Circle's EIP-712 domain name for this deployment, read from the token on-chain (it differs between chains). */
  usdcDomainName: string;
  rpcUrls: readonly string[];
  explorer: string;
  l1Fee: L1Fee;
  /** Average block time, used to turn "the last N hours" into block ranges. */
  blockSeconds: number;
  /** Blocks the filler waits after its own lock before filling on QIE: its reorg margin, at its own risk. */
  confirmations: number;
  /** The key of the mainnet this testnet stands in for, so sandbox quotes are priced at real conditions. */
  mainnet?: string;
}

/**
 * Source networks Landfall accepts USDC from: Circle's native USDC, which implements EIP-3009, on each. The client
 * re-checks the domain against the token before every intent. A network is live where its escrow is deployed
 * (deployments/<network>/source.json for Base, sources/<key>.json for the others).
 */
export const SOURCE_CHAINS = {
  base: {
    chainId: 8453,
    name: "Base",
    network: "mainnet",
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdcDomainName: "USD Coin",
    rpcUrls: ["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://base.drpc.org"],
    explorer: "https://base.blockscout.com",
    l1Fee: "op-stack",
    blockSeconds: 0.2,
    confirmations: 10,
  },
  ethereum: {
    chainId: 1,
    name: "Ethereum",
    network: "mainnet",
    usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    usdcDomainName: "USD Coin",
    rpcUrls: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org", "https://eth.llamarpc.com"],
    explorer: "https://eth.blockscout.com",
    l1Fee: "none",
    blockSeconds: 12,
    confirmations: 2,
  },
  arbitrum: {
    chainId: 42161,
    name: "Arbitrum",
    network: "mainnet",
    usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    usdcDomainName: "USD Coin",
    rpcUrls: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"],
    explorer: "https://arbitrum.blockscout.com",
    l1Fee: "arbitrum",
    blockSeconds: 0.25,
    confirmations: 10,
  },
  optimism: {
    chainId: 10,
    name: "OP Mainnet",
    network: "mainnet",
    usdc: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
    usdcDomainName: "USD Coin",
    rpcUrls: ["https://mainnet.optimism.io", "https://optimism-rpc.publicnode.com", "https://optimism.drpc.org"],
    explorer: "https://optimism.blockscout.com",
    l1Fee: "op-stack",
    blockSeconds: 2,
    confirmations: 5,
  },
  baseSepolia: {
    chainId: 84532,
    name: "Base Sepolia",
    network: "testnet",
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    usdcDomainName: "USDC",
    rpcUrls: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com", "https://base-sepolia.gateway.tenderly.co"],
    explorer: "https://base-sepolia.blockscout.com",
    l1Fee: "op-stack",
    blockSeconds: 2,
    confirmations: 1,
    mainnet: "base",
  },
  sepolia: {
    chainId: 11155111,
    name: "Sepolia",
    network: "testnet",
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    usdcDomainName: "USDC",
    rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.drpc.org"],
    explorer: "https://eth-sepolia.blockscout.com",
    l1Fee: "none",
    blockSeconds: 12,
    confirmations: 1,
    mainnet: "ethereum",
  },
  arbitrumSepolia: {
    chainId: 421614,
    name: "Arbitrum Sepolia",
    network: "testnet",
    usdc: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
    usdcDomainName: "USD Coin",
    rpcUrls: ["https://sepolia-rollup.arbitrum.io/rpc", "https://arbitrum-sepolia-rpc.publicnode.com"],
    explorer: "https://arbitrum-sepolia.blockscout.com",
    l1Fee: "arbitrum",
    blockSeconds: 0.25,
    confirmations: 1,
    mainnet: "arbitrum",
  },
  optimismSepolia: {
    chainId: 11155420,
    name: "OP Sepolia",
    network: "testnet",
    usdc: "0x5fd84259d66Cd46123540766Be93DFE6D43130D7",
    usdcDomainName: "USDC",
    rpcUrls: ["https://sepolia.optimism.io", "https://optimism-sepolia-rpc.publicnode.com"],
    explorer: "https://optimism-sepolia.blockscout.com",
    l1Fee: "op-stack",
    blockSeconds: 2,
    confirmations: 1,
    mainnet: "optimism",
  },
} as const satisfies Record<string, SourceChain>;

export type SourceChainKey = keyof typeof SOURCE_CHAINS;

export function usdcDomain(chain: SourceChainKey): UsdcDomain {
  const c = SOURCE_CHAINS[chain];
  return { name: c.usdcDomainName, version: "2", chainId: c.chainId, verifyingContract: c.usdc };
}

/** The source chain with this id, if Landfall knows it. */
export function sourceChainById(chainId: number | bigint): (SourceChain & { key: SourceChainKey }) | null {
  const entry = Object.entries(SOURCE_CHAINS).find(([, c]) => c.chainId === Number(chainId));
  return entry ? { ...(entry[1] as SourceChain), key: entry[0] as SourceChainKey } : null;
}

/** Source chains of one network, Base first. */
export function sourceChainsOf(network: "mainnet" | "testnet"): SourceChainKey[] {
  return (Object.keys(SOURCE_CHAINS) as SourceChainKey[]).filter((k) => SOURCE_CHAINS[k].network === network);
}

/** QIE mainnet contracts Landfall settles into or reads (verified in validation B4/B5). */
export const QIE = {
  chainId: 1990,
  name: "QIE",
  qusdc: "0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5",
  qieIds: {
    free: "0x8777d01d509D0eA71FB38F88F79867da558d5018",
    paid: "0xCFBcBCA93c607590b211c81C7DBcdbd7eD6CC6ED",
  },
  imole: "0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD",
  rpcUrls: ["https://rpc1mainnet.qie.digital", "https://rpc2mainnet.qie.digital"],
  explorer: "https://mainnet.qie.digital",
} as const;

/** QIE testnet: only rpc4 and rpc5 answer; eth_getLogs is capped at 10,000 blocks. No QUSDC, QIE ID or Imole exist here. */
export const QIE_TESTNET = {
  chainId: 1983,
  name: "QIE Testnet",
  rpcUrls: ["https://rpc4testnet.qie.digital", "https://rpc5testnet.qie.digital"],
  explorer: "https://testnet.qie.digital",
} as const;
