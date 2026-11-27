/**
 * DEV ONLY: an EIP-6963 wallet backed by a key in localStorage ("sureword.devKey"), for browser QA and recordings
 * without an extension. Imported only when import.meta.env.DEV, so production builds never contain it.
 */
import { type Hex, type TypedDataDefinition, createWalletClient, numberToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { qieTransport } from "./chain.js";
import { NETWORKS } from "./config.js";

const key = localStorage.getItem("sureword.devKey") as Hex | null;

if (key) {
  const account = privateKeyToAccount(key);
  let chainId = Number(new URLSearchParams(location.search).get("network") === "mainnet" ? 1990 : 1983);
  const listeners: Record<string, ((value: unknown) => void)[]> = {};
  const network = () => Object.values(NETWORKS).find((n) => n.chain.id === chainId)!;

  /** Typed data arrives JSON-encoded, so integers come back as strings; restore them from the declared types. */
  const revive = (types: Record<string, { name: string; type: string }[]>, type: string, value: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const field of types[type] ?? []) {
      const v = value[field.name];
      out[field.name] = /^u?int\d*$/.test(field.type) ? BigInt(v as string) : types[field.type] ? revive(types, field.type, v as Record<string, unknown>) : v;
    }
    return out;
  };

  const provider = {
    async request({ method, params }: { method: string; params?: unknown[] }) {
      switch (method) {
        case "eth_requestAccounts":
        case "eth_accounts":
          return [account.address];
        case "eth_chainId":
          return numberToHex(chainId);
        case "wallet_switchEthereumChain":
          chainId = Number((params![0] as { chainId: string }).chainId);
          listeners.chainChanged?.forEach((l) => l(numberToHex(chainId)));
          return null;
        case "eth_signTypedData_v4": {
          const data = JSON.parse(params![1] as string) as TypedDataDefinition & { types: Record<string, { name: string; type: string }[]> };
          const { EIP712Domain: _, ...types } = data.types;
          return account.signTypedData({
            domain: { ...data.domain, chainId: Number(data.domain!.chainId) },
            types,
            primaryType: data.primaryType,
            message: revive(types, data.primaryType as string, data.message as Record<string, unknown>),
          } as Parameters<typeof account.signTypedData>[0]);
        }
        case "eth_sendTransaction": {
          const tx = params![0] as { to: Hex; data: Hex; gas?: Hex; value?: Hex };
          const n = network();
          const wallet = createWalletClient({ account, chain: n.chain, transport: qieTransport(n) });
          return wallet.sendTransaction({ to: tx.to, data: tx.data, ...(tx.gas ? { gas: BigInt(tx.gas) } : {}), ...(tx.value ? { value: BigInt(tx.value) } : {}), type: "legacy" });
        }
        default:
          throw Object.assign(new Error(`dev wallet: ${method} not supported`), { code: 4200 });
      }
    },
    on(event: string, listener: (value: unknown) => void) {
      (listeners[event] ??= []).push(listener);
    },
    removeListener(event: string, listener: (value: unknown) => void) {
      listeners[event] = (listeners[event] ?? []).filter((l) => l !== listener);
    },
  };

  const announce = () =>
    window.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", {
        detail: Object.freeze({ info: { uuid: "sureword-dev", name: "Dev wallet", icon: "", rdns: "dev.sureword" }, provider }),
      }),
    );
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
}
