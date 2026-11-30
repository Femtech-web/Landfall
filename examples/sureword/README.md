# Sureword

Sureword records backed commercial promises on QIE. A client and a freelancer sign the same terms, and the client backs a share of the payment from a reserve that cannot back anything else. From then on the parties' own actions and the clock settle the outcome. Each outcome goes on the client's public record, which no one can edit, including whoever deployed the contract.

**Live:** [sureword-neon.vercel.app](https://sureword-neon.vercel.app) (QIE mainnet and testnet).

Sureword is a reference application for [Landfall](../../README.md): a client with USDC on Base funds a reserve, or pays a commitment, through Landfall's public widget. Sureword is not part of Landfall's hackathon submission, and it is not a product we operate.

## How a commitment runs

| Step | Who | On chain |
|---|---|---|
| Draft | Either party | Nothing. The draft travels as a link whose fragment carries the terms and the first signature. |
| Sign | Both parties | Nothing: both sign the same EIP-712 `Commitment`. |
| Open | Anyone with both signatures | `open` moves `amount × backingBps` from the client's free reserve into allocation. |
| Deliver | Freelancer | `markDelivered(id, keccak256(note))` starts the review window. |
| Review | Client | `reject(id, keccak256(reason))` inside the window. Silence is acceptance. |
| Pay | Anyone | `pay` sends straight to the freelancer, never more than is owed. |
| Settle | Anyone, after the due time | `settle` sends the backing to the freelancer, records a miss, and leaves the rest owed. |

There are six outcomes: **Kept**, **Kept late** (paid in full after a miss), **Missed**, **Rejected**, **Lapsed** (delivery was never marked) and **Cancelled** (both parties signed). "Missed" records what the clock saw. It is not a judgement of misconduct.

The contract has no owner, no fees, no upgrade path and no oracle. It is unaudited, so `maxHeld` caps its total reserves at deployment: 20 QUSDC on mainnet.

## How it uses Landfall

Only through what any QIE application can use: Landfall's widget, installed from npm.

```bash
pnpm add @uselandfall/widget
```

```tsx
import { LandfallPay } from "@uselandfall/widget/react";

<LandfallPay network="mainnet" kind="arrive" to={client} amount="25" gas lock onStatus={(s) => s.phase === "landed" && refresh()} />
```

`src/ui/Landfall.tsx` renders that component and passes its status events on.
- When the widget reports `landed`, Sureword re-reads the client's balance on QIE. It never acts on the event alone.
- The client then moves the QUSDC into the reserve, or pays, in one QIE transaction.
- The widget's QIE for gas pays for that transaction.

Sureword uses only the published `@uselandfall/widget` package and calls no private API. It has its own `package.json` and lockfile, outside Landfall's workspace. It gets no special terms from Landfall's fillers.

The mainnet runs under Evidence used the widget's script tag. Since 2026-11-30 the app installs the npm package, which loads the same hosted widget and frame.

## QIE notes for application developers

Building Sureword surfaced the same QIE behaviours Landfall had to handle. Sureword handles them itself in `src/lib/chain.ts`:

- **Gas preparation.** QIE nodes answer `eth_fillTransaction` with a gas limit that covers only the intrinsic cost. viem tries that method first, so the transport refuses it, and gas is estimated instead with 30% headroom; QIE's own estimates leave almost none.
- **Reading fees.** QIE receipts omit `effectiveGasPrice` for legacy transactions. Read the transaction's `gasPrice` instead.
- **Event history.** `eth_getLogs` is capped at 10,000 blocks, so history is read in 9,000-block windows from the deployment block.
- **No permit.** QUSDC has no EIP-2612 permit, so a deposit or a payment is an exact approval followed by the call.
- **Fresh events.** A node can serve a receipt before its logs. The commitment page re-reads history instead of trusting the first answer.

It also found one defect in Landfall. An Arrive to another address delivered its QIE for gas back to the sender, not to the recipient who needs it. Landfall's SDK now sends it to the recipient (`docs/validation/README.md`, live defects).

## Layout

```
contracts/   Foundry: src/Sureword.sol, 19 unit tests (one a golden vector shared with the app), 2 invariants
app/         Vite + React + viem. src/lib (commitment encoding, chain access, wallet), src/pages, src/ui
app/scripts/scenario.ts   runs one commitment end to end between two labelled wallets and records it
scripts/deploy.sh         deploys and verifies on QIE testnet or mainnet
deployments/              addresses, written by the deploy script
docs/results/             recorded scenarios
```

## Run it

```bash
cd examples/sureword/contracts && forge test                 # unit tests, invariants, golden vector
cd ../app && pnpm install --ignore-workspace && pnpm test     # the app's encoding against the same vector
pnpm dev                                                      # http://localhost:5180
```

For local QA without a browser extension, a dev-only wallet reads a key from `localStorage["sureword.devKey"]`. Production builds never include it. To exercise the widget against a local Landfall, set `VITE_LANDFALL_ORIGIN=http://localhost:5173`.

A recorded scenario between the two labelled wallets in `.secrets/`:

```bash
pnpm scenario --network testnet --outcome kept|missed|rejected --amount 0.5 --backing 5000 --review 60 --pay 60
```

## Evidence

See [docs/results/README.md](docs/results/README.md). Every commitment there is a controlled test between our own labelled wallets: `sureword-client` and `sureword-freelancer`. None of it is customer activity.
