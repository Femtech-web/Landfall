# Landfall

**One signature with USDC on another network completes an action on QIE.**

QIE is building the infrastructure of digital trust. Today, reaching it is the hard part:
- QUSDC can only be minted from Ethereum, through QIE's own bridge.
- No third-party bridge or intent network supports QIE (chain 1990).
- Every QUSDC transaction needs native QIE gas, which trades a few hundred dollars a day.

Landfall takes a user from USDC they already hold to a completed QIE action, with **no native gas required from them** and no network switching:
- **Arrive:** receive QUSDC plus a small amount of QIE gas.
- **Pay:** pay a QIE ID such as `bola.qie` directly from another network.
- **Actions:** complete an action in a QIE application, such as paying an [Imole](https://github.com/Onegeex/IMOLE) solar installment.

We didn't invent cross-chain swaps. We measured a QIE adoption bottleneck and built an independently verifiable route through it.

## Where it fits

| | Role | Here |
|---|---|---|
| **QIE** | Digital trust infrastructure: QUSDC, QIE IDs, a fast EVM chain | Where every intent completes |
| **Landfall** | **Access.** It makes QIE reachable from USDC people already hold elsewhere, with no bridge, no exchange and no QIE gas | This repository: contracts, SDK, filler, web app, widget |
| **Sureword** | Financially accountable commerce on QIE: backed promises with records nobody can edit | [`examples/sureword`](examples/sureword/README.md): a reference application built on Landfall's public widget. It is live at [sureword-neon.vercel.app](https://sureword-neon.vercel.app), on QIE mainnet with a 20 QUSDC cap. It is not part of this submission |
| **Imole** | Real-world energy payments: pay-as-you-go solar kits on QIE | An independent project, reached through `ImoleAdapter` and [`examples/imole-integration`](examples/imole-integration/README.md). This is not a partnership |

## Integrate

The widget is one element in plain HTML, and a component in React, Next.js, Vue and Angular, published on npm as [`@uselandfall/widget`](https://www.npmjs.com/package/@uselandfall/widget) ([source](packages/widget/README.md)):

```tsx
import { LandfallPay } from "@uselandfall/widget/react";

<LandfallPay network="mainnet" kind="pay" name="shop.qie" amount="25" lock onStatus={(s) => s.phase === "landed" && checkOrderOnQie(s.id)} />
```

The [widget guide](https://landfall-nu.vercel.app/docs/widget) shows every framework side by side. The examples range from a static shop page ([`examples/basic-checkout`](examples/basic-checkout/README.md)) to a full application ([`examples/sureword`](examples/sureword/README.md)).

> **Status (2026-11-27):** live on testnet; mainnet Stage 1 contracts deployed. Each result is labelled by where it was measured:
> - **Fork:** the contracts pass 20/20 against Circle's real USDC on a Base fork, and 31/31 against QUSDC, QIE ID and Imole on a QIE mainnet fork.
> - **Testnet:** Base Sepolia → QIE testnet runs the full system: contracts, the filler/relayer/keeper service, the SDK and the web app. Campaign `2026-11-27T0834Z` passed 10/10 scenarios with every transaction recorded, unwinds included. Defects that only live networks exposed are listed with their fixes in [`docs/validation`](docs/validation/README.md#t-testnet-rehearsal-gate-before-real-money).
> - **Mainnet:** Stage 1 was deployed 2026-11-27, after both fork suites passed again at that day's blocks. Measured the same day (every hash, fee and balance change is in [`docs/results/mainnet`](docs/results/mainnet/2026-11-27-stage1.md)):
>   - **Arrive** from USDC on Base settled in **25.7 s**, signed by a wallet holding no ETH and no QIE.
>   - **Pay a QIE ID:** 0.2 USDC from Base to `raynd15003.qie`, a free ID claimed in QIE Wallet, settled in **20.8 s**.
>   - **Arrive from USDC on Ethereum** settled in **36 s**, through the same filler. The fee was 7.1% of 1 USDC, almost all of it Ethereum gas.
>   - **Arrive from Arbitrum** (0.5 USDC) settled in **13.7 s**; **from OP Mainnet** in **27.4 s**, with a 1.4% fee, gas included.
>   - **A payment into Imole's public demo solar kit** settled in **25.5 s**.
>   - **A failing action was delivered to the fallback**, and **a declined preview unwound**: the fill was refunded 5 s after its deadline.
>   - The filler's ledger values every receipt at the price actually paid.
>   - Two incidents were found live; both are fixed and written up.
> - **Leaving QIE (reverse route):** QUSDC on QIE out to USDC on Base, live on mainnet with the same caps. It uses the same intent and hashlock, with a `DepartEscrow` on QIE: QUSDC has no EIP-3009, so the depositor approves and locks it with two QIE transactions.
>   - The `DepartEscrow` fork suite (B8) passed 4/4 against the real QUSDC before deployment.
>   - On testnet, from the CLI and the web app, a departure settled 19 s after the approval.
>   - On mainnet, 0.5 QUSDC settled as 0.470146 USDC plus ETH for gas, in 93 s. That time includes a minute lost to a defect, since fixed.
>   - Three live defects are written up with their fixes in [`docs/results/testnet/2026-11-27-depart`](docs/results/testnet/2026-11-27-depart/README.md) and [`docs/results/mainnet`](docs/results/mainnet/2026-11-27-stage1.md).
> - **Source chains:** Base, Ethereum, Arbitrum and OP Mainnet are live on mainnet, each with the same escrow, the same caps and a real intent settled from it. A further chain with Circle's USDC needs one script (`scripts/deploy/deploy-source.sh`) and a proven run before the app offers it.

## How it works

1. The user signs one EIP-3009 `ReceiveWithAuthorization` for USDC. Its nonce is the hash of the whole intent (route, amounts, fees, recipient, action, deadlines, hashlock), so changing any field invalidates the signature.
2. `SourceEscrow` (Base) pulls the USDC under a hash time-lock.
3. The filler escrows QUSDC in `DestinationExecutor` (QIE). In the same transaction it funds a claim key generated in the user's browser.
4. The browser verifies the fill on QIE, previews the outcome, and reveals the secret in its own claim. **Settlement is "execute or deliver":** the action runs, or the QUSDC reaches the user's fallback address. A failed action can never leave the user with nothing after the secret is public.
5. The filler redeems the USDC on Base with the revealed secret. If anything stalls, anyone can trigger refunds on both chains; none of Landfall's services are required.

Landfall is trust-minimized against the filler and its own services. It is **not** trustless, and it doesn't remove QUSDC's custody risk. The exact conditions are in [`docs/security/settlement-guarantees.md`](docs/security/settlement-guarantees.md).

## Repository

```
contracts/evm/                Foundry (solc 0.8.28, evm_version shanghai: QIE rejects Cancun opcodes)
  src/intent/                 Intent schema, id, window ordering
  src/source/SourceEscrow.sol            Base, Ethereum, Arbitrum, OP Mainnet: 3009 pull + hash time-lock
  src/source/DepartEscrow.sol            QIE, for leaving QIE: the depositor's own lock + the same hash time-lock
  src/destination/DestinationExecutor.sol QIE: fill, execute-or-deliver settlement, refunds
  src/destination/QieNames.sol           on-chain QIE ID resolution
  src/destination/NoNames.sol            resolves nothing: the executor on Base for the reverse route
  src/adapters/ImoleAdapter.sol          pay an Imole PAYG plan
  src/testnet/                TESTNET ONLY stand-ins: tQUSDC, QIE ID registries, a merchant and a refusing app
  test/unit/                  offline fuzz properties and golden-vector generation
  test/scenario/              cross-chain adversarial scenarios, mapped to the settlement guarantees
  test/invariant/             stateful invariants (conservation, terminality, settlement never pays the filler)
  test/fork/base/             B1: against Circle's real FiatToken v2.2 on Base
  test/fork/qie/              B4: against QUSDC, QIE ID and Imole on QIE mainnet
packages/protocol/            intent schema, ids, secrets, 3009 typed data, chains and RPC lists (byte-identical to the contracts)
packages/sdk/                 the depositor's client: prepare, sign, track, the reveal rules (decide.ts), recovery files
packages/testkit/             local chains and misbehaving RPC proxies (down, blackhole, lie, QIE gas quirks)
packages/widget/              @uselandfall/widget: the widget for plain HTML, React/Next.js, Vue and Angular
services/filler/              filler + relayer + keeper: quotes, locks, fills, redeems, refunds, resubmits leaked claims
apps/cli/                     recovery kit (resume, recover, locks, refund) and the recorded testnet campaign
apps/web/                     web app: send, track, recover, evidence center, judge walkthrough, docs, /embed + widget
fixtures/golden/              contract-generated vectors that every TypeScript package is tested against
docs/security/                settlement guarantees and trust model
docs/validation/              blocking checks B1–B7 and the testnet gate T: results and prepared paid steps
docs/results/                 recorded evidence: fork runs, testnet campaigns, the official-route baseline and mainnet Stage 1
deployments/                  deployed addresses per network, written by scripts/deploy/deploy.sh
examples/basic-checkout/      a static shop page taking a Pay with the widget
examples/imole-integration/   topping up Imole's public demo solar kit from Base
examples/sureword/            Sureword: a full reference application on QIE (its own contracts, app, tests and evidence)
```

## Deployments

| Network | Contract | Address |
|---|---|---|
| Base Sepolia (84532) | `SourceEscrow` | `0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716` |
| QIE testnet (1983) | `DestinationExecutor` | `0x63300E1a7da605dC961D43810F25E3489802f29e` |
| Cloudflare | filler/relayer/keeper (testnet) | [`landfall-filler-testnet.truly-learning-app.workers.dev`](https://landfall-filler-testnet.truly-learning-app.workers.dev/v1/health) |
| **Base (8453)** | `SourceEscrow` (Stage 1: 2 USDC per intent, 50 USDC open) | `0x35Ce2E5d44261Acd8be74d4F91775B545DE8461F` (verified on Sourcify) |
| **QIE (1990)** | `DestinationExecutor` | `0x814b14BAdE84d283f6c22677Ad424f581fb92940` (verified on the QIE explorer) |
| **QIE (1990)** | `ImoleAdapter` | `0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716` (verified on the QIE explorer) |

| QIE (1990) | `Sureword` (reference application, not Landfall; holdings capped at 20 QUSDC) | `0x35Ce2E5d44261Acd8be74d4F91775B545DE8461F` (verified on the QIE explorer) |
| QIE testnet (1983) | `Sureword` | `0x4a22b78EA95A8F8A9590dC7a2F7834f533a157E9` |

Deployers reuse nonces across chains, so some mainnet and testnet addresses coincide on *different* chains: always read an address together with its chain. The complete list, including the testnet stand-ins, is in [`deployments/`](deployments/).

## Commands

```bash
make build        # compile
make test         # offline contract suites: fuzz, scenarios, invariants, golden vectors
make ts-test      # every TypeScript package: protocol, SDK, service (golden vectors checked byte for byte)
make fork-base    # B1 on a Base mainnet fork
make fork-qie     # B4 on a QIE mainnet fork
make validate     # B1 + B4 pinned to recent blocks, recorded under docs/results/fork-validation/
make service      # the filler/relayer/keeper on testnet (keys in .secrets/, see scripts/keys/generate.sh)
make web          # the web app at http://localhost:5173, talking to the service above
make campaign     # the recorded testnet campaign, written to docs/results/testnet/<stamp>/
make hooks        # enable the pre-commit secret scan
```

Further source chains get the same escrow, with the same caps, and the filler picks them up on its next deploy:

```bash
scripts/deploy/deploy-source.sh mainnet ethereum   # or arbitrum, optimism; testnet: sepolia, arbitrumSepolia, optimismSepolia
scripts/deploy/filler-cloudflare.sh mainnet
pnpm --filter @landfall/cli landfall send --network mainnet --source ethereum --kind arrive --amount 1
```

The reverse route has its own contracts, filler and operator key:

```bash
scripts/deploy/deploy-depart.sh testnet            # DepartEscrow on QIE, DestinationExecutor + NoNames on Base
scripts/deploy/verify-depart.sh testnet
scripts/deploy/filler-cloudflare.sh testnet-depart --secrets
pnpm --filter @landfall/cli landfall send --network testnet --direction depart --kind arrive --amount 1
```

Fork targets use public RPCs by default; override them with `BASE_RPC_URL` and `QIE_RPC_URL`. The service and CLI take comma-separated `SOURCE_RPC_URLS` and `QIE_RPC_URLS` (see `.env.example`).

### Mainnet operations

The filler's own wallets are run from the CLI. Each command simulates first with `--dry-run`, and every live run records its transactions, fees and timings under `docs/results/baseline/`:

```bash
pnpm --filter @landfall/cli landfall ops balances                       # every role on Base, Ethereum, Arbitrum, OP, BSC and QIE
pnpm --filter @landfall/cli landfall ops acquire-qie-bsc --bnb 0.0055    # BNB → wQIE (PancakeSwap) → QIE token bridge → native QIE
pnpm --filter @landfall/cli landfall ops official-route --usdc 8         # Base USDC → CCTP → Ethereum → QIE bridge → vault → QUSDC
pnpm --filter @landfall/cli landfall ops send --chain qie --from filler --to operator --amount 0.5
```

The official route is both the baseline measurement and the filler's rebalancing cycle. Whether the filler pays for itself is answered from its own receipts at `GET /v1/economics`, explained in [`docs/economics`](docs/economics/README.md).

### Hosting

The service runs unchanged in two places:
- **On Node:** `make service`, with state in `node:sqlite`.
- **On Cloudflare** (`scripts/deploy/filler-cloudflare.sh testnet`):
  - A Worker fronts one Durable Object per network.
  - The Durable Object owns the engine, keeps its state in its own SQLite storage, and ticks every 3 s from an alarm.
  - A one-minute cron restarts the alarm loop if it ever stops.
  - Keys travel from `.secrets/` into Worker secrets through a pipe and are never printed.

Never run both at once: two services signing with the same keys collide on nonces.

### Recover an intent without this repository's website or service

```bash
pnpm --filter @landfall/cli landfall recover --network testnet --file landfall-0x….recovery.json
pnpm --filter @landfall/cli landfall locks   --network testnet --depositor 0xYourAddress
pnpm --filter @landfall/cli landfall refund  --network testnet --id 0xLockId --payer-key-file key.json
```

## License

MIT. See [`LICENSE`](LICENSE).
