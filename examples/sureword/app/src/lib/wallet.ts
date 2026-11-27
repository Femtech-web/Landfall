import { useSyncExternalStore } from "react";
import { type Address, type EIP1193Provider, type WalletClient, createWalletClient, custom, getAddress, numberToHex } from "viem";

import type { Network } from "./config.js";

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
}

interface AnnounceEvent extends Event {
  detail: { info: { uuid: string; name: string; icon: string; rdns: string }; provider: EIP1193Provider };
}

const LAST = "sureword.wallet";
let state: WalletState = { options: [], connected: null, account: null, chainId: null };
const listeners = new Set<() => void>();

function set(patch: Partial<WalletState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

const storage = {
  get: () => {
    try {
      return localStorage.getItem(LAST);
    } catch {
      return null;
    }
  },
  set: (id: string | null) => {
    try {
      if (id) localStorage.setItem(LAST, id);
      else localStorage.removeItem(LAST);
    } catch {
      // Without storage the wallet is simply not reconnected next time.
    }
  },
};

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

async function adopt(option: WalletOption, accounts: readonly string[]) {
  const chainId = Number(await option.provider.request({ method: "eth_chainId" }));
  bind(option);
  set({ connected: option, account: getAddress(accounts[0]!), chainId });
  storage.set(option.id);
}

function addOption(option: WalletOption) {
  if (state.options.some((o) => o.id === option.id)) return;
  set({ options: [...state.options, option] });
  if (!state.connected && storage.get() === option.id) {
    void (option.provider.request({ method: "eth_accounts" }) as Promise<string[]>).then((a) => (a.length ? adopt(option, a) : undefined)).catch(() => undefined);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (event) => {
    const { info, provider } = (event as AnnounceEvent).detail;
    addOption({ id: info.rdns || info.uuid, name: info.name, icon: info.icon, provider });
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  setTimeout(() => {
    const injected = (window as { ethereum?: EIP1193Provider }).ethereum;
    if (state.options.length === 0 && injected) addOption({ id: "injected", name: "Browser wallet", icon: "", provider: injected });
  }, 400);
}

export async function connect(option: WalletOption) {
  const accounts = (await option.provider.request({ method: "eth_requestAccounts" })) as string[];
  await adopt(option, accounts);
}

export function disconnect() {
  storage.set(null);
  set({ connected: null, account: null, chainId: null });
}

/** Moves the wallet to the network's chain, adding the chain first if the wallet has never seen it. */
export async function ensureChain(network: Network) {
  const option = state.connected;
  if (!option || state.chainId === network.chain.id) return;
  const chainId = numberToHex(network.chain.id);
  try {
    await option.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    if ((error as { code?: number }).code !== 4902) throw error;
    await option.provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: network.chain.name,
          nativeCurrency: network.chain.nativeCurrency,
          rpcUrls: [...network.chain.rpcUrls.default.http],
          blockExplorerUrls: [network.explorer],
        },
      ],
    });
  }
  set({ chainId: network.chain.id });
}

/** A viem wallet client for the connected account on the network's chain. */
export async function walletFor(network: Network): Promise<WalletClient> {
  const { connected, account } = state;
  if (!connected || !account) throw new Error("Connect a wallet first.");
  await ensureChain(network);
  return createWalletClient({ account, chain: network.chain, transport: custom(connected.provider) });
}

export function useWallet(): WalletState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
