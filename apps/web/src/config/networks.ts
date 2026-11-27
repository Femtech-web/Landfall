import { QIE, QIE_TESTNET, SOURCE_CHAINS, type SourceChainKey, type UsdcDomain, sourceChainsOf } from "@landfall/protocol";
import { type Address, type Hex, encodeAbiParameters, keccak256, stringToHex } from "viem";

export type NetworkKey = "testnet" | "mainnet";

export interface AdapterField {
  key: string;
  label: string;
  placeholder: string;
  hint?: string;
}

export interface AdapterProfile {
  name: string;
  address: Address;
  app: string;
  title: string;
  description: string;
  fields: AdapterField[];
  encode(values: Record<string, string>): Hex;
  /** Only for demonstrating "execute or deliver"; never offered as a real application. */
  demonstratesFallback?: boolean;
}

export interface SourceProfile {
  /** "qie" only on a departure, where the source is QIE. */
  key: SourceChainKey | "qie";
  chainId: number;
  name: string;
  /** The token that leaves this chain, and the chain's gas token. */
  symbol: string;
  native: string;
  rpcUrls: string[];
  escrow: Address;
  usdc: Address;
  explorer: string;
  usdcDomain: UsdcDomain;
  /** An escrow is deployed on this chain, so intents can start here. */
  live: boolean;
}

export interface NetworkProfile {
  key: NetworkKey;
  /** "depart" leaves QIE: `source` is QIE and `qie` (the destination) is Base. */
  direction: "arrive" | "depart";
  label: string;
  route: string;
  deployed: boolean;
  testTokens: boolean;
  /** The source chain this profile is bound to (Base unless chosen with withSource). */
  source: SourceProfile;
  /** Every source chain of this network, live or not, Base first. */
  sources: SourceProfile[];
  qie: {
    chainId: number;
    name: string;
    rpcUrls: string[];
    executor: Address;
    explorer: string;
    native: string;
    token: { address: Address; symbol: string };
  };
  qieIds: { free: Address; paid: Address };
  adapters: AdapterProfile[];
  relayerUrl: string;
  /** Names the testnet registries hold, so the sandbox can be tried without registering anything. */
  sampleNames: string[];
}

interface SourceDeployment {
  chainId: number;
  sourceEscrow: Address;
  usdc: Address;
}

interface DestinationDeployment {
  chainId: number;
  destinationExecutor: Address;
  qusdc: Address;
  freeIds: Address;
  paidIds: Address;
  adapters: Address[];
  adapterNames: string[];
}

interface DepartDestinationDeployment {
  chainId: number;
  destinationExecutor: Address;
  qusdc: Address;
  noNames: Address;
}

const deployments = import.meta.glob<SourceDeployment | DestinationDeployment | DepartDestinationDeployment>(["../../../../deployments/*/*.json", "../../../../deployments/*/sources/*.json", "../../../../deployments/*/depart/*.json"], {
  eager: true,
  import: "default",
});

function deployment<T>(network: NetworkKey, leg: string): T | null {
  return (deployments[`../../../../deployments/${network}/${leg}.json`] as T | undefined) ?? null;
}

const ZERO = "0x0000000000000000000000000000000000000000" as Address;

const bytes32Of = (text: string) => encodeAbiParameters([{ type: "bytes32" }], [keccak256(stringToHex(text))]);

const ADAPTERS: Record<string, Omit<AdapterProfile, "name" | "address">> = {
  ImoleAdapter: {
    app: "Imole",
    title: "Pay a solar installment",
    description: "Pays toward an active Imole pay-as-you-go solar plan. Only what the plan still owes is taken; any rest is delivered to you.",
    fields: [{ key: "planId", label: "Imole plan number", placeholder: "1", hint: "The plan id shown in the Imole app." }],
    encode: (v) => encodeAbiParameters([{ type: "uint256" }], [BigInt(v.planId || "0")]),
  },
  TestMerchantAdapter: {
    app: "Sandbox merchant",
    title: "Pay a merchant invoice",
    description: "A testnet stand-in for a QIE application: the merchant is paid and an InvoicePaid event records your reference.",
    fields: [{ key: "invoice", label: "Invoice reference", placeholder: "INV-0042" }],
    encode: (v) => bytes32Of(v.invoice || "landfall-invoice"),
  },
  TestRejectingAdapter: {
    app: "Refusing app",
    title: "An application that refuses",
    description: "Always rejects the call, to show execute or deliver: the preview warns you, and if you accept delivery the tQUSDC comes to you instead.",
    fields: [],
    encode: () => "0x",
    demonstratesFallback: true,
  },
};

/** The hosted services (services/filler on Cloudflare); VITE_RELAYER_* points a build at another, e.g. a local one. */
const HOSTED_RELAYERS: Record<NetworkKey, string> = {
  testnet: "https://landfall-filler-testnet.truly-learning-app.workers.dev",
  mainnet: "https://landfall-filler-mainnet.truly-learning-app.workers.dev",
};

function relayerUrl(network: NetworkKey): string {
  const env = network === "testnet" ? import.meta.env.VITE_RELAYER_TESTNET : import.meta.env.VITE_RELAYER_MAINNET;
  return (env as string | undefined) ?? HOSTED_RELAYERS[network];
}

/** A network's source chains: Base's escrow is deployments/<network>/source.json, the others' sources/<chain>.json. */
function sourcesFor(network: NetworkKey): SourceProfile[] {
  return sourceChainsOf(network).map((key, i) => {
    const chain = SOURCE_CHAINS[key];
    const recorded = deployment<SourceDeployment>(network, i === 0 ? "source" : `sources/${key}`);
    const usdc = (recorded?.usdc ?? chain.usdc) as Address;
    return {
      key,
      chainId: chain.chainId,
      name: chain.name,
      rpcUrls: [...chain.rpcUrls],
      escrow: recorded?.sourceEscrow ?? ZERO,
      usdc,
      explorer: chain.explorer,
      symbol: "USDC",
      native: "ETH",
      usdcDomain: { name: chain.usdcDomainName, version: "2", chainId: chain.chainId, verifyingContract: usdc },
      live: Boolean(recorded),
    };
  });
}

/** The profile bound to one source chain (by key or chain id); unknown chains leave it unchanged. */
export function withSource(network: NetworkProfile, chain: SourceProfile["key"] | number | bigint | undefined): NetworkProfile {
  if (chain === undefined) return network;
  const source = network.sources.find((s) => (typeof chain === "string" ? s.key === chain : s.chainId === Number(chain)));
  return source && source.chainId !== network.source.chainId ? { ...network, source } : network;
}

function build(key: NetworkKey): NetworkProfile {
  const testnet = key === "testnet";
  const qie = testnet ? QIE_TESTNET : QIE;
  const sources = sourcesFor(key);
  const destination = deployment<DestinationDeployment>(key, "destination");
  const live = sources.filter((s) => s.live).map((s) => s.name);
  return {
    key,
    direction: "arrive",
    label: testnet ? "Testnet sandbox" : "Mainnet",
    route: `${live.length ? live.join(", ") : sources[0]!.name} → ${testnet ? "QIE testnet" : "QIE"}`,
    deployed: Boolean(sources[0]!.live && destination),
    testTokens: testnet,
    source: sources[0]!,
    sources,
    qie: {
      chainId: qie.chainId,
      name: qie.name,
      rpcUrls: [...qie.rpcUrls],
      executor: destination?.destinationExecutor ?? ZERO,
      explorer: qie.explorer,
      native: "QIE",
      token: { address: destination?.qusdc ?? (testnet ? ZERO : QIE.qusdc), symbol: testnet ? "tQUSDC" : "QUSDC" },
    },
    qieIds: destination ? { free: destination.freeIds, paid: destination.paidIds } : { ...QIE.qieIds },
    adapters: (destination?.adapters ?? []).flatMap((address, i) => {
      const name = destination!.adapterNames[i]!;
      const profile = ADAPTERS[name];
      return profile ? [{ ...profile, name, address }] : [];
    }),
    relayerUrl: relayerUrl(key),
    sampleNames: testnet ? ["bola.qie", "ada.qie"] : [],
  };
}

export const NETWORKS: Record<NetworkKey, NetworkProfile> = { testnet: build("testnet"), mainnet: build("mainnet") };

/**
 * The reverse route, QUSDC on QIE out to USDC on Base (deployments/<network>/depart/). Its executor resolves no names
 * and allows no adapters, so a departure is always an Arrive.
 */
function buildDepart(key: NetworkKey): NetworkProfile | null {
  const recorded = deployment<SourceDeployment>(key, "depart/source");
  const destination = deployment<DepartDestinationDeployment>(key, "depart/destination");
  if (!recorded || !destination) return null;
  const testnet = key === "testnet";
  const qie = testnet ? QIE_TESTNET : QIE;
  const base = SOURCE_CHAINS[testnet ? "baseSepolia" : "base"];
  const symbol = testnet ? "tQUSDC" : "QUSDC";
  const source: SourceProfile = {
    key: "qie",
    chainId: qie.chainId,
    name: qie.name,
    symbol,
    native: "QIE",
    rpcUrls: [...qie.rpcUrls],
    escrow: recorded.sourceEscrow,
    usdc: recorded.usdc,
    explorer: qie.explorer,
    // QUSDC has no EIP-3009, so nothing is signed against this domain: the depositor approves and locks instead.
    usdcDomain: { name: "QUSDC", version: "2", chainId: qie.chainId, verifyingContract: recorded.usdc },
    live: true,
  };
  const env = testnet ? import.meta.env.VITE_RELAYER_TESTNET_DEPART : import.meta.env.VITE_RELAYER_MAINNET_DEPART;
  return {
    key,
    direction: "depart",
    label: testnet ? "Testnet sandbox" : "Mainnet",
    route: `${qie.name} → ${base.name}`,
    deployed: true,
    testTokens: testnet,
    source,
    sources: [source],
    qie: {
      chainId: base.chainId,
      name: base.name,
      rpcUrls: [...base.rpcUrls],
      executor: destination.destinationExecutor,
      explorer: base.explorer,
      native: "ETH",
      token: { address: destination.qusdc, symbol: "USDC" },
    },
    qieIds: { free: destination.noNames, paid: destination.noNames },
    adapters: [],
    relayerUrl: (env as string | undefined) ?? `https://landfall-filler-${key}-depart.truly-learning-app.workers.dev`,
    sampleNames: [],
  };
}

export const DEPARTS: Partial<Record<NetworkKey, NetworkProfile>> = Object.fromEntries(
  (["testnet", "mainnet"] as const).flatMap((key) => {
    const profile = buildDepart(key);
    return profile ? [[key, profile]] : [];
  }),
);

/** Every profile this app serves, both directions. */
export const PROFILES: NetworkProfile[] = [...Object.values(NETWORKS), ...Object.values(DEPARTS)];

export const FAUCETS = {
  usdc: { label: "Circle faucet: 20 USDC on Base Sepolia", url: "https://faucet.circle.com" },
  qie: { label: "QIE testnet faucet", url: "https://qie.digital/faucet" },
};

export const txUrl = (explorer: string, hash: string) => `${explorer}/tx/${hash}`;
export const addressUrl = (explorer: string, address: string) => `${explorer}/address/${address}`;
