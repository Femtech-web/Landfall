# @uselandfall/sdk

The depositor-side client for [Landfall](https://landfall-nu.vercel.app): one USDC signature on Base, Ethereum, Arbitrum or OP Mainnet becomes a completed action on QIE. It arrives as QUSDC with gas, as a payment to a QIE ID, or as a call into a QIE app. The SDK holds the safety rules, so an integration cannot reveal the secret early by mistake.

Most apps want the [widget](https://www.npmjs.com/package/@uselandfall/widget), which wraps all of this in one element. Use the SDK to build your own interface, a bot or a backend.

```bash
npm install @uselandfall/sdk
```

```ts
import { HttpRelayer, LandfallClient, WebStorageStore, hostedConfig } from "@uselandfall/sdk";

// Landfall's mainnet deployment, entering from Base ("ethereum", "arbitrum" and "optimism" also work).
const { relayerUrl, ...config } = hostedConfig("mainnet", "base");
const client = new LandfallClient({ ...config, relayer: new HttpRelayer(relayerUrl), store: new WebStorageStore(localStorage) });

// 1. Quote, generate the secret and the claim key, and persist them.
const session = await client.prepare({
  depositor,
  amountIn: 1_000_000n, // 1 USDC
  action: { kind: "pay", name: "shop.qie" }, // or { kind: "arrive", recipient }
  fallbackRecipient: depositor,
  acceptFallback: true,
});
// The fee, itemized: session.costs.{sourceGas, destinationGas, claimGas, gasDrop, rebalancing, margin}

// 2. One signature from the user's wallet: an EIP-3009 authorization, not an approval. No ETH needed.
await client.attachSignature(session.id, await wallet.signTypedData(client.authorization(session)));

// 3. Hand it to the relayer, then step until it ends.
await client.submit(session.id);
for (;;) {
  const { decision } = await client.step(session.id);
  if (decision.action === "done" || decision.action === "halt" || decision.action === "awaitRefund") break;
  await new Promise((r) => setTimeout(r, 2500));
}
```

`step` reads both chains and applies `decide`, the depositor's rules as one pure function:
1. Never reveal unless every QIE endpoint agrees on a matching fill.
2. Never reveal within 5 minutes of the claim deadline.
3. Reveal a failing action's fallback only if the depositor accepted delivery.
4. Retry a claim until it settles once the secret may be public.
5. Otherwise, unwind through the refund.

It is safe to call after a restart or from several tabs.

**Recovery.** `exportRecovery(session)` gives a file that finishes or unwinds the intent from any device; `importRecovery(text)` verifies it first. In Node, `@uselandfall/sdk/node` adds a `FileStore`. `ChainReader.locksOf(address, fromBlock)` finds a depositor's locks with no file at all.

**What's included.** The SDK also re-exports the protocol it speaks (intent hashing, typed data, chains and RPC lists, contract ABIs). `DEPLOYMENTS` holds Landfall's deployed addresses on mainnet and testnet, from the same records the site uses. `hostedConfig("testnet")` targets the [sandbox](https://landfall-nu.vercel.app/tour), which uses test tokens.

**Limits.** Mainnet intents are capped at 2 USDC (50 open) until an independent review. By default the client refuses a fee above both 1% and 0.05 USDC. Entering from Ethereum costs more in gas, so set `maxFlatFee` (for example `250_000n`) when you use it.

[Docs](https://landfall-nu.vercel.app/docs/sdk) · [Source](https://github.com/Femtech-web/Landfall/tree/main/packages/sdk) · [Every mainnet receipt](https://landfall-nu.vercel.app/transparency) · MIT
