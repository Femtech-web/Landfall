import { QIE, QIE_TESTNET, SOURCE_CHAINS, type UsdcDomain } from "@landfall/protocol";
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

export interface NetworkProfile {
  key: NetworkKey;
  label: string;
  route: string;
  deployed: boolean;
  testTokens: boolean;
  source: {
    chainId: number;
    name: string;
    rpcUrls: string[];
    escrow: Address;
    usdc: Address;
    explorer: string;
    usdcDomain: UsdcDomain;
  };
  qie: {
    chainId: number;
    name: string;
    rpcUrls: string[];
    executor: Address;
    explorer: string;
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

const deployments = import.meta.glob<SourceDeployment | DestinationDeployment>("../../../../deployments/*/*.json", {
  eager: true,
  import: "default",
});

function deployment<T>(network: NetworkKey, leg: "source" | "destination"): T | null {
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

function build(key: NetworkKey): NetworkProfile {
  const testnet = key === "testnet";
  const chain = testnet ? SOURCE_CHAINS.baseSepolia : SOURCE_CHAINS.base;
  const qie = testnet ? QIE_TESTNET : QIE;
  const source = deployment<SourceDeployment>(key, "source");
  const destination = deployment<DestinationDeployment>(key, "destination");
  const usdc = (source?.usdc ?? chain.usdc) as Address;
  return {
    key,
    label: testnet ? "Testnet sandbox" : "Mainnet",
    route: testnet ? "Base Sepolia → QIE testnet" : "Base → QIE",
    deployed: Boolean(source && destination),
    testTokens: testnet,
    source: {
      chainId: chain.chainId,
      name: chain.name,
      rpcUrls: [...chain.rpcUrls],
      escrow: source?.sourceEscrow ?? ZERO,
      usdc,
      explorer: chain.explorer,
      usdcDomain: { name: chain.usdcDomainName, version: "2", chainId: chain.chainId, verifyingContract: usdc },
    },
    qie: {
      chainId: qie.chainId,
      name: qie.name,
      rpcUrls: [...qie.rpcUrls],
      executor: destination?.destinationExecutor ?? ZERO,
      explorer: qie.explorer,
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

export const FAUCETS = {
  usdc: { label: "Circle faucet: 20 USDC on Base Sepolia", url: "https://faucet.circle.com" },
  qie: { label: "QIE testnet faucet", url: "https://qie.digital/faucet" },
};

export const txUrl = (explorer: string, hash: string) => `${explorer}/tx/${hash}`;
export const addressUrl = (explorer: string, address: string) => `${explorer}/address/${address}`;
