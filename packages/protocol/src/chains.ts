import type { Address } from "viem";

import type { UsdcDomain } from "./authorization.js";

/**
 * Source networks Landfall accepts USDC from. Arbitrum and Ethereum follow once the Base loop is proven on mainnet.
 * The EIP-712 domain name differs between Circle's deployments: "USD Coin" on Base mainnet, "USDC" on Base Sepolia
 * (both read from DOMAIN_SEPARATOR on-chain). The client re-checks the domain against the token before every intent.
 */
export const SOURCE_CHAINS = {
  base: {
    chainId: 8453,
    name: "Base",
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdcDomainName: "USD Coin",
    rpcUrls: ["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://base.drpc.org"],
    explorer: "https://base.blockscout.com",
  },
  baseSepolia: {
    chainId: 84532,
    name: "Base Sepolia",
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    usdcDomainName: "USDC",
    rpcUrls: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com", "https://base-sepolia.gateway.tenderly.co"],
    explorer: "https://base-sepolia.blockscout.com",
  },
} as const satisfies Record<
  string,
  { chainId: number; name: string; usdc: Address; usdcDomainName: string; rpcUrls: readonly string[]; explorer: string }
>;

export type SourceChainKey = keyof typeof SOURCE_CHAINS;

export function usdcDomain(chain: SourceChainKey): UsdcDomain {
  const c = SOURCE_CHAINS[chain];
  return { name: c.usdcDomainName, version: "2", chainId: c.chainId, verifyingContract: c.usdc };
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
