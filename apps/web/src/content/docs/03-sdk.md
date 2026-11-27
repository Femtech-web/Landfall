# SDK

`@landfall/sdk` is the depositor-side client the web app and the CLI are built on. It holds the safety rules, so an integration cannot reveal a secret early by mistake.

```ts
import { HttpRelayer, LandfallClient, WebStorageStore } from "@landfall/sdk";

const client = new LandfallClient({
  endpoints: {
    source: { chainId: 84532, rpcUrls: ["https://sepolia.base.org"], escrow },
    qie: { chainId: 1983, rpcUrls: ["https://rpc4testnet.qie.digital", "https://rpc5testnet.qie.digital"], executor },
  },
  usdcDomain: { name: "USDC", version: "2", chainId: 84532, verifyingContract: usdc },
  qusdc,
  qieIds: { free, paid },
  relayer: new HttpRelayer("https://relayer.example"),
  store: new WebStorageStore(localStorage),
});

// 1. Quote, generate the secret and claim key, persist them.
const session = await client.prepare({
  depositor,
  amountIn: 1_000_000n,
  action: { kind: "pay", name: "bola.qie" },
  fallbackRecipient: depositor,
  acceptFallback: true,
  gasDrop: false, // QIE for gas, paid in the fee; defaults to true for Arrive only
  // gasDropTo: where that QIE goes; defaults to an Arrive's recipient, otherwise fallbackRecipient
});

// The fee, itemized: session.costs.{sourceGas, destinationGas, claimGas, gasDrop, rebalancing, margin}

// 2. One signature from the user's wallet.
await client.attachSignature(session.id, await wallet.signTypedData(client.authorization(session)));

// 3. Hand it to the relayer, then step until it ends.
await client.submit(session.id);
for (;;) {
  const { decision } = await client.step(session.id);
  if (decision.action === "done" || decision.action === "halt" || decision.action === "awaitRefund") break;
  await new Promise((r) => setTimeout(r, 2500));
}
```

## What `step` does

Each call reads both chains, then applies `decide`, the depositor's safety rules as one pure function:

1. Never reveal unless every QIE endpoint agrees on a fill that matches the intent.
2. Never reveal after `dstExpiry − 300 s`, judged on the later of the local and QIE clocks.
3. Reveal a previewed fallback only if the depositor accepted delivery.
4. Once a claim may have been broadcast, retry it until it settles or the window closes.
5. Otherwise, unwind through the source refund from `srcExpiry`.

`step` performs the client's own actions (submit, reveal, retry) and returns the decision, the session and the chain view. It is safe to call from several tabs or after a restart.

## Errors

| Error | Meaning | Anything signed? |
|---|---|---|
| `DomainMismatch` | The configured USDC domain does not match the token on-chain | No |
| `QuoteRejected` | The filler's quote breaks a client limit: fee above 1% and above 0.05 USDC (`maxFeeBps`, `maxFlatFee`), a gas drop that wasn't requested, itemized costs that don't add up, amounts or windows | No |
| `NameNotResolved` | The QIE ID does not resolve on every endpoint | No |
| `NetworkUnavailable` | An endpoint did not answer; retry | No |
| `RecoveryError` | A recovery file failed verification | n/a |

## Storage and recovery

Sessions are written before signing, and again before any claim is broadcast. `exportRecovery(session)` gives a file holding the intent, the secret and the claim key; `importRecovery(text)` verifies the file before use. In Node, `@landfall/sdk/node` adds a `FileStore` that writes atomically with mode 600.
