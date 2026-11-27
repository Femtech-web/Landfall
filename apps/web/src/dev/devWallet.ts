/**
 * DEV ONLY: an EIP-6963 wallet backed by a testnet key in localStorage ("landfall.devKey"), for browser QA and demo
 * recordings without an extension. Imported only when import.meta.env.DEV, so production builds never contain it.
 */
import { SOURCE_CHAINS } from "@landfall/protocol";
import { type Hex, type TypedDataDefinition, createWalletClient, fallback, http, numberToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

const key = localStorage.getItem("landfall.devKey") as Hex | null;

if (key) {
  const account = privateKeyToAccount(key);
  let chainId: number = SOURCE_CHAINS.baseSepolia.chainId;
  const listeners: Record<string, ((value: unknown) => void)[]> = {};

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
          const tx = params![0] as { to: Hex; data: Hex };
          const wallet = createWalletClient({ account, chain: baseSepolia, transport: fallback(SOURCE_CHAINS.baseSepolia.rpcUrls.map((u) => http(u))) });
          return wallet.sendTransaction({ to: tx.to, data: tx.data });
        }
        default:
          throw Object.assign(new Error(`dev wallet: ${method} not supported`), { code: 4200 });
      }
    },
    on(event: string, listener: (value: unknown) => void) {
      (listeners[event] ??= []).push(listener);
    },
    removeListener() {},
  };

  const icon = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#9c6f14"/><text x="16" y="21" font-size="13" text-anchor="middle" fill="#fff" font-family="monospace">DEV</text></svg>')}`;
  const announce = () =>
    window.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", {
        detail: Object.freeze({ info: { uuid: "landfall-dev-wallet", name: "Dev wallet (testnet key)", icon, rdns: "dev.landfall.wallet" }, provider }),
      }),
    );
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
}
