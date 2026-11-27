import { type Address, type Chain, defineChain } from "viem";

export type NetworkKey = "mainnet" | "testnet";

export interface Deployment {
  network: NetworkKey;
  chainId: number;
  sureword: Address;
  token: Address;
  freeIds: Address;
  paidIds: Address;
  maxHeld: number | string;
  deployedAtBlock: number;
}

export interface Network {
  key: NetworkKey;
  label: string;
  chain: Chain;
  explorer: string;
  deployment: Deployment | null;
  /** Token label as users see it on this network. */
  token: string;
}

const qie = (id: number, name: string, rpcs: string[], explorer: string) =>
  defineChain({
    id,
    name,
    nativeCurrency: { name: "QIE", symbol: "QIE", decimals: 18 },
    rpcUrls: { default: { http: rpcs } },
    blockExplorers: { default: { name: "QIE explorer", url: explorer } },
  });

const found = import.meta.glob<Deployment>("../../../deployments/*.json", { eager: true, import: "default" });
const deployment = (key: NetworkKey) => Object.entries(found).find(([path]) => path.endsWith(`/${key}.json`))?.[1] ?? null;

export const NETWORKS: Record<NetworkKey, Network> = {
  mainnet: {
    key: "mainnet",
    label: "QIE mainnet",
    chain: qie(1990, "QIE", ["https://rpc1mainnet.qie.digital", "https://rpc2mainnet.qie.digital"], "https://mainnet.qie.digital"),
    explorer: "https://mainnet.qie.digital",
    deployment: deployment("mainnet"),
    token: "QUSDC",
  },
  testnet: {
    key: "testnet",
    label: "QIE testnet",
    chain: qie(1983, "QIE Testnet", ["https://rpc4testnet.qie.digital", "https://rpc5testnet.qie.digital"], "https://testnet.qie.digital"),
    explorer: "https://testnet.qie.digital",
    deployment: deployment("testnet"),
    token: "test QUSDC",
  },
};

/** Where Landfall's public widget is served. Sureword uses nothing else of Landfall. */
export const LANDFALL_ORIGIN: string = import.meta.env.VITE_LANDFALL_ORIGIN ?? "https://landfall-nu.vercel.app";

export const TOKEN_DECIMALS = 6;

export function defaultNetwork(): NetworkKey {
  const asked = new URLSearchParams(location.search).get("network");
  if (asked === "mainnet" || asked === "testnet") return asked;
  return NETWORKS.mainnet.deployment ? "mainnet" : "testnet";
}
