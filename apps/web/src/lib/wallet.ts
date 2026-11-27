import { useSyncExternalStore } from "react";
import { type Address, type EIP1193Provider, type Hex, type TypedDataDefinition, createWalletClient, custom, getAddress, numberToHex } from "viem";

import type { NetworkProfile } from "../config/networks";

/** A browser wallet announced through EIP-6963, or the legacy injected provider. */
export interface WalletOption {
  id: string;
  name: string;
  icon: string;
  provider: EIP1193Provider;
}

export interface WalletState {
  options: WalletOption[];
  connected: WalletOption | null;
  account: Address | null;
  chainId: number | null;
  connecting: boolean;
}

interface AnnounceEvent extends Event {
  detail: { info: { uuid: string; name: string; icon: string; rdns: string }; provider: EIP1193Provider };
}

const LAST_WALLET = "landfall.wallet";

let state: WalletState = { options: [], connected: null, account: null, chainId: null, connecting: false };
const listeners = new Set<() => void>();

function set(patch: Partial<WalletState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function remember(id: string | null) {
  try {
    if (id) localStorage.setItem(LAST_WALLET, id);
    else localStorage.removeItem(LAST_WALLET);
  } catch {
    // Storage unavailable: the wallet simply is not reconnected on the next visit.
  }
}

function recall(): string | null {
  try {
    return localStorage.getItem(LAST_WALLET);
  } catch {
    return null;
  }
}

function addOption(option: WalletOption) {
  if (state.options.some((o) => o.id === option.id)) return;
  set({ options: [...state.options, option] });
  if (!state.connected && recall() === option.id) void reconnect(option);
}

function bind(option: WalletOption) {
  const provider = option.provider as EIP1193Provider & { on?: EIP1193Provider["on"] };
  provider.on?.("accountsChanged", (accounts: readonly Address[]) => {
    if (state.connected?.id !== option.id) return;
    if (accounts.length === 0) disconnect();
    else set({ account: getAddress(accounts[0]!) });
  });
  provider.on?.("chainChanged", (chainId: string) => {
    if (state.connected?.id === option.id) set({ chainId: Number(chainId) });
  });
}

async function reconnect(option: WalletOption) {
  const accounts = (await option.provider.request({ method: "eth_accounts" })) as Address[];
  if (accounts.length === 0) return;
  const chainId = Number(await option.provider.request({ method: "eth_chainId" }));
  bind(option);
  set({ connected: option, account: getAddress(accounts[0]!), chainId });
}

if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (event) => {
    const { info, provider } = (event as AnnounceEvent).detail;
    addOption({ id: info.rdns || info.uuid, name: info.name, icon: info.icon, provider });
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  // Wallets that predate EIP-6963 only inject window.ethereum.
  setTimeout(() => {
    const injected = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
    if (injected && state.options.length === 0) {
      addOption({ id: "injected", name: "Browser wallet", icon: "", provider: injected });
    }
  }, 400);
}

export async function connect(option: WalletOption): Promise<void> {
  set({ connecting: true });
  try {
    const accounts = (await option.provider.request({ method: "eth_requestAccounts" })) as Address[];
    const chainId = Number(await option.provider.request({ method: "eth_chainId" }));
    bind(option);
    set({ connected: option, account: getAddress(accounts[0]!), chainId });
    remember(option.id);
  } finally {
    set({ connecting: false });
  }
}

export function disconnect() {
  remember(null);
  set({ connected: null, account: null, chainId: null });
}

/** Wallets only sign EIP-712 for the chain they are on, so the source chain must be active before signing. */
export async function ensureChain(network: NetworkProfile): Promise<void> {
  const provider = requireProvider();
  const target = network.source.chainId;
  if (state.chainId === target) return;
  const chainId = numberToHex(target);
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    if ((error as { code?: number }).code !== 4902) throw error;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: network.source.name,
          nativeCurrency: { name: network.source.native === "ETH" ? "Ether" : network.source.native, symbol: network.source.native, decimals: 18 },
          rpcUrls: network.source.rpcUrls,
          blockExplorerUrls: [network.source.explorer],
        },
      ],
    });
  }
  set({ chainId: target });
}

export async function signTypedData(typedData: TypedDataDefinition): Promise<Hex> {
  const account = requireAccount();
  const wallet = createWalletClient({ account, transport: custom(requireProvider()) });
  return wallet.signTypedData({ ...typedData, account } as Parameters<typeof wallet.signTypedData>[0]);
}

export async function sendTransaction(network: NetworkProfile, tx: { to: Address; data: Hex; gas?: bigint }): Promise<Hex> {
  await ensureChain(network);
  const account = requireAccount();
  const wallet = createWalletClient({ account, transport: custom(requireProvider()) });
  return wallet.sendTransaction({ ...tx, account, chain: null });
}

function requireProvider(): EIP1193Provider {
  if (!state.connected) throw new Error("Connect a wallet first.");
  return state.connected.provider;
}

function requireAccount(): Address {
  if (!state.account) throw new Error("Connect a wallet first.");
  return state.account;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useWallet(): WalletState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Wallet errors a person should read in plain words. */
export function walletErrorMessage(error: unknown): string {
  const e = error as { code?: number; shortMessage?: string; message?: string };
  if (e.code === 4001 || /rejected|denied/i.test(e.message ?? "")) return "You declined the request in your wallet. Nothing was signed.";
  return e.shortMessage ?? e.message ?? "The wallet returned an error.";
}
