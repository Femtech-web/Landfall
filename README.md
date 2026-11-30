<div align="center">

<img src="apps/web/public/favicon.svg" width="72" height="72" alt="Landfall logo" />

# Landfall

**USDC from Base, Ethereum, Arbitrum or OP Mainnet, done on QIE, in one signature.** No bridge, no gas token to find first.

### Your money arrives on QIE before anyone is paid for moving it.
**The filler is repaid only with a secret your browser reveals after your delivery is on QIE.**

[Demo video](https://youtu.be/L5W-15oTZ_w) · [Live app](https://landfall-nu.vercel.app) · [12-minute guided tour](https://landfall-nu.vercel.app/tour) · [Every mainnet receipt](https://landfall-nu.vercel.app/transparency) · [Widget](https://www.npmjs.com/package/@uselandfall/widget) and [SDK](https://www.npmjs.com/package/@uselandfall/sdk) on npm · [Docs](https://landfall-nu.vercel.app/docs)

[![CI](https://github.com/Femtech-web/Landfall/actions/workflows/ci.yml/badge.svg)](https://github.com/Femtech-web/Landfall/actions/workflows/ci.yml)
[![Live check](https://github.com/Femtech-web/Landfall/actions/workflows/live-check.yml/badge.svg)](https://github.com/Femtech-web/Landfall/actions/workflows/live-check.yml)
[![npm](https://img.shields.io/npm/v/@uselandfall/widget?label=%40uselandfall%2Fwidget&color=b9f26a)](https://www.npmjs.com/package/@uselandfall/widget)
[![npm](https://img.shields.io/npm/v/@uselandfall/sdk?label=%40uselandfall%2Fsdk&color=b9f26a)](https://www.npmjs.com/package/@uselandfall/sdk)
[![License: MIT](https://img.shields.io/badge/license-MIT-b9f26a)](LICENSE)
![Tests](https://img.shields.io/badge/tests-235%20passing-b9f26a)
![Mainnet](https://img.shields.io/badge/mainnet-11%20intents%20·%205%20chains-4fe3d2)
![Contracts](https://img.shields.io/badge/contracts-no%20owner%20·%20no%20upgrade-4fe3d2)
![QIE](https://img.shields.io/badge/QIE-QUSDC%20·%20QIE%20ID%20·%20gas%20·%20Imole-4fe3d2)

**QIE Hackathon 3.0:** Developer Infrastructure & Tooling (also fits DeFi & Financial Infrastructure)

</div>

QIE is building the infrastructure of digital trust: one payment name for all your crypto (QIE ID), KYC done once in QIE Wallet, QUSDC as its dollar, and real applications on top. **Landfall makes that infrastructure reachable for users and capital beyond QIE's own network**, from the USDC people already hold on Base, Ethereum, Arbitrum or OP Mainnet.

Today the way in is QIE's own stablecoin route, which we ran on mainnet with real money ([the official route, measured](docs/results/baseline/2026-11-27-official-route.md)):
- **Seven transactions on three chains** (Base, Ethereum, QIE) and **three gas tokens** (ETH on Base, ETH on Ethereum, QIE), before the first payment.
- **About 6 minutes at best from Base**, paying Circle's 0.01% fast transfer, since almost 5 of them are QIE's bridge operator. Our run took **26 minutes** on Circle's free standard transfer.
- **QIE for gas is a separate errand.** Not every major exchange lists it (Bybit doesn't), so a newcomer needs one that does, or a swap and QIE's token bridge from BSC ([how we got ours](docs/results/baseline/2026-11-27-getting-qie-gas.md)).

No third-party bridge or intent network served QIE when we checked.

**Landfall makes it one signature and about half a minute, gas included, without asking the user to trust the party that moves the money.**

1. **You sign one USDC authorization** (EIP-3009) on Base, Ethereum, Arbitrum or OP Mainnet. It is not an approval, and it needs no ETH: a relayer submits it and pays the gas. Its nonce is the hash of the whole intent, so the signature covers every field.
2. **The USDC is locked in an escrow with no owner**, under a hashlock whose secret exists only in your browser.
3. **A filler delivers on QIE first.** It sends QUSDC, QIE for your first transactions' gas, and gas for a one-time claim key your browser generated.
4. **Your browser reveals the secret only inside its own claim**, and only after every QIE endpoint shows a matching fill. The claim either executes what you asked or delivers the QUSDC to you:
   - **Arrive:** the QUSDC lands at your address.
   - **Pay:** it pays a QIE ID.
   - **Actions:** it completes a call into a QIE app.

   The filler is repaid on the source chain with that secret and nothing else. If anything stalls before the reveal, anyone can refund you; no Landfall service is needed.

The rule that protects the depositor is one pure function ([`packages/sdk/src/decide.ts`](packages/sdk/src/decide.ts)); everything else follows from it:

```ts
// The source is locked and the secret has not been revealed.
if (view.destination === "none") {
  if (view.qieTime > Number(t.fillDeadline)) return refundOrWait(view, srcExpiry, "no fill before the fill deadline");
  return { action: "wait", reason: "waiting for the filler" };
}
if (view.qieTime > dstExpiry - revealMargin) {
  return refundOrWait(view, srcExpiry, "too close to the claim deadline to reveal safely");
}
if (!view.preview) return { action: "wait", reason: "no settlement preview yet" };
if (view.preview.outcome !== "executed" && !session.acceptFallback) {
  return refundOrWait(view, srcExpiry, `the action would not execute (${view.preview.outcome}); declined`);
}
return { action: "reveal" }; // only now does the secret leave the browser, inside the claim itself
```

It runs on mainnet today, capped at 2 USDC per intent and 50 USDC open until an independent security review:
- **Arrive** from Base settled in **25.7 s**, signed by a wallet holding no ETH and no QIE. From Arbitrum it took **13.7 s**, and from OP Mainnet the fee was **1.4%**, gas included.
- **A payment to `raynd15003.qie`**, a free QIE ID claimed in QIE Wallet, settled in **20.8 s**.
- **An installment on Imole's public demo solar kit**, paid from Base, switched the kit on.
- **The same route back out:** QUSDC on QIE became USDC on Base.
- **The first mainnet intent failed.** A setup mistake meant no fill, so the browser never revealed, and the money came back by itself.
- **The filler's own books are public, and positive.**

## For judges

**Check every mainnet claim in one command**, from a clone, with Node 20+ and nothing to install, no account and no key:

```bash
node scripts/check-live.mjs
```

It reads Base, Ethereum, Arbitrum, OP Mainnet, QIE and the live services, and prints one line per claim, each `PASS` with what it read. The claims:
- every escrow carries the Stage 1 caps over the right token;
- no contract has an owner or an upgrade path;
- every transaction of every recorded mainnet intent succeeded (36 of them);
- the QIE ID payment and the departure delivered exactly the promised amounts;
- the QIE ID still resolves to the address that was paid;
- exposure is inside the caps;
- the four fillers are up and their books are positive;
- the site, the widget and the npm package are live.

A [workflow](.github/workflows/live-check.yml) runs it every six hours: that is the *Live check* badge above.

**Five minutes, no wallet:**
1. **[Transparency](https://landfall-nu.vercel.app/transparency):** every mainnet intent with its explorer links, the official-route baseline, the filler's live ledger, and every defect that live conditions exposed, with its fix.
2. **[Recover](https://landfall-nu.vercel.app/recover):** paste any address and see its recent locks and their status, read straight from the chains. This needs no Landfall server.
3. **[The guided tour](https://landfall-nu.vercel.app/tour):** twelve minutes on testnet with test USDC from Circle's faucet. Arrive, pay a QIE ID, complete an app action, watch one refuse, leave QIE, then try to lose the money.

## Proven on mainnet

Every hash, fee and balance change is in [`docs/results/mainnet/2026-11-27-stage1.md`](docs/results/mainnet/2026-11-27-stage1.md).

**The count:**
- **11 payments, settled by 45 transactions** of their own: locks, fills, claims, redeems and refunds. Three of the payments exercised failure paths on purpose.
- **Across Base, Ethereum, Arbitrum, OP Mainnet, QIE and BSC**, Landfall's wallets, one-time claim keys included, had sent 112 mainnet transactions by 2026-11-30. Besides the 45, they cover the deployments, the measured official route, buying QIE gas through BSC, and moving our own funds between chains, such as [topping up the filler's USDC on Base](docs/results/baseline/) for departures.
- **All 11 payments came from our own test wallets.** Landfall has no outside users yet.

| # | What | Result |
|---|---|---|
| 1 | Arrive, 1 USDC from Base (the first intent) | **No fill: refunded** 6 s after expiry; the secret was never revealed |
| 2 | Arrive, 1 USDC from Base | **Settled in 25.7 s**: 0.962710 QUSDC and 0.02 QIE |
| 3 | Imole's public demo solar kit, 0.2 USDC | **Executed in 25.5 s**; the kit switched on |
| 4 | An Imole plan that does not exist, fallback accepted | **Delivered to the payer in 25.8 s**; Imole untouched |
| 5 | The same plan, fallback declined | **Unwound**: both legs refunded |
| – | Arrive for Sureword's client, through the public widget | **Settled in 19.5 s** |
| 6 | Arrive, 1 USDC **from Ethereum** | **Settled in 36 s** (fee 7.1%: Ethereum gas) |
| 7 | **Leaving QIE**: 0.5 QUSDC → USDC on Base | **Settled**: 0.470146 USDC and 0.00001 ETH |
| 8 | **Pay a QIE ID**: 0.2 USDC to `raynd15003.qie` | **Settled in 20.8 s** |
| 9 | Arrive, 0.5 USDC **from Arbitrum** | **Settled in 13.7 s** |
| 10 | Arrive, 0.5 USDC **from OP Mainnet** | **Settled in 27.4 s**, fee 1.4% |

**The filler's books**, from its receipts at actual gas prices ([`/v1/economics`](https://landfall-filler-mainnet.truly-learning-app.workers.dev/v1/economics), method in [`docs/economics`](docs/economics/README.md)):
- After the ten forward intents: **+0.082598 USDC before rebalancing, +0.050386 after the reserve.**
- The departure netted +0.002297.
- Every fee is itemized, and every line is a cost someone pays. Nothing is subsidized.

## Try it

- **Without real money:** the [testnet sandbox](https://landfall-nu.vercel.app/tour) (Base Sepolia → QIE testnet, and back). The QIE ID registries, QUSDC and apps there are testnet stand-ins, labelled as such.
- **With real USDC:** [landfall-nu.vercel.app/app](https://landfall-nu.vercel.app/app), switched to Mainnet. One signature from Base, Ethereum, Arbitrum or OP Mainnet; or **From QIE** to leave.
- **From a terminal:**

  ```bash
  pnpm --filter @landfall/cli landfall send --network testnet --kind arrive --amount 1
  pnpm --filter @landfall/cli landfall send --network testnet --kind pay --name bola.qie --amount 1
  pnpm --filter @landfall/cli landfall send --network testnet --direction depart --kind arrive --amount 1
  ```

- **In your app:** see [For QIE builders](#for-qie-builders).

## How it works

```mermaid
sequenceDiagram
    autonumber
    participant B as Your browser
    participant S as SourceEscrow (Base, Ethereum, Arbitrum, OP)
    participant F as Filler (relayer, keeper)
    participant E as DestinationExecutor (QIE)
    B->>F: intent + one USDC authorization (nonce = intent hash)
    F->>S: lock the USDC under hashlock h = sha256(s)
    F->>E: fill: QUSDC, QIE for gas, gas for B's one-time claim key
    B->>E: read the fill on every QIE endpoint, preview the outcome
    B->>E: claim(intent, s): execute, or deliver to you
    F->>S: redeem the USDC with the now-public s
    Note over S,E: No fill, or a declined preview: s is never revealed and anyone refunds the lock after expiry
```

- **Execute or deliver.** Once the secret is public, the filler can collect on the source chain, so settlement on QIE can no longer refund you there. It therefore guarantees one of two outcomes: the action runs, or the QUSDC is delivered to you. Before revealing, your browser asks the executor for a `preview` of the outcome, which needs no secret; if you did not accept delivery and the action would fail, the browser never reveals, and both legs unwind into refunds.
- **QIE IDs** are resolved on chain in the executor (`QieNames`), from QIE's free-ID and paid-ID registries. The client resolves the name on every endpoint before you sign and binds the address into what you sign. If the name is re-pointed before settlement, the new address is never paid.
- **Leaving QIE.** QUSDC has neither EIP-3009 nor a permit. The depositor therefore approves exactly the amount and locks it in `DepartEscrow` on QIE, two transactions; the same `DestinationExecutor` delivers USDC on Base. Everything after the lock is unchanged.
- **Recovery without us.** Every intent has a recovery file. With it, any device can finish or unwind the intent through the CLI or this site. Without it, a lock can still be found by depositor address and refunded by anyone after expiry, for a capped tip.

The full model, guarantee by guarantee, is in [`docs/security/settlement-guarantees.md`](docs/security/settlement-guarantees.md).

## What it uses on QIE

| QIE component | How Landfall uses it |
|---|---|
| **QUSDC** | The settlement asset: delivered on arrival, paid into names and apps, locked to leave |
| **QIE ID** | Pay any `.qie` name, from the free-ID and paid-ID registries, resolved and re-checked on chain at settlement |
| **QIE gas** | Delivered with an Arrive, so a new user's first QIE transaction just works |
| **QIE applications** | Called through allowlisted adapters: [Imole](https://github.com/Onegeex/IMOLE)'s pay-as-you-go solar plans on mainnet (`ImoleAdapter`; an independent project, not a partnership) |
| **QIE Wallet** | Any wallet works. The mainnet QIE ID payment went to a free ID claimed in QIE Wallet |

## For QIE builders

**The widget** is one element in plain HTML and a component in React, Next.js, Vue and Angular, published on npm as [`@uselandfall/widget`](https://www.npmjs.com/package/@uselandfall/widget) ([source](packages/widget/README.md)):

```bash
npm install @uselandfall/widget
```

```tsx
import { LandfallPay } from "@uselandfall/widget/react";

<LandfallPay network="mainnet" kind="pay" name="shop.qie" amount="25" source="arbitrum" lock
  onStatus={(s) => s.phase === "landed" && checkOrderOnQie(s.id)} />;
```

Arrive and Pay need nothing deployed on your side. An app that wants the payment to call its own contract writes a small adapter. The [integration guide](https://landfall-nu.vercel.app/docs/integrations) shows the interface, how to fork-test it against your live contracts, and how an adapter ships with the next executor version.

**Built on it, as an outside developer would:**
- **[Sureword](examples/sureword/README.md)** ([live](https://sureword-neon.vercel.app)): backed commercial promises on QIE. It is a full application, with its own contracts, app, tests and mainnet evidence, that uses only the published widget (`@uselandfall/widget/react`). Building it found and fixed a real defect: gas for someone else's Arrive now goes to the recipient. It is a reference application, not part of this submission.
- **[An Imole top-up app](examples/imole-integration/README.md)** in Vue: `@uselandfall/widget/vue` for the payment, `@uselandfall/sdk` for Landfall's addresses and a live itemized price before any wallet connects.
- **[A static checkout page](examples/basic-checkout/README.md)** in plain HTML, with the hosted script and no build step.

Each one checks the outcome on QIE through its public RPC rather than trusting the widget's events.

**The SDK**, on npm as [`@uselandfall/sdk`](https://www.npmjs.com/package/@uselandfall/sdk), is the depositor's side: prepare, authorize, track, reveal (through `decide.ts`), retry and recover, with Landfall's deployed addresses built in (`hostedConfig("mainnet", "arbitrum")`). The site, the widget and the CLI all use it.

## Checked and attacked

- **Against real mainnet state, before any money:**
  - B1: 20/20 against Circle's FiatToken on a Base fork.
  - B4: 31/31 against QUSDC, both QIE ID registries and a live Imole plan on a QIE fork. Hostile adapters are included: reverting, gas-burning, return-bombing, reentrant and greedy.
  - B8: 4/4, `DepartEscrow` against the real QUSDC.

  All were pinned and recorded in [`docs/results/fork-validation`](docs/results/fork-validation).
- **Offline contract suites: 42.** These cover fuzzed properties, cross-chain adversarial scenarios mapped to the guarantees, stateful invariants (conservation, terminality, settlement never pays the filler) and golden vectors that every TypeScript package is checked against byte for byte.
- **The client under hostile infrastructure.** The SDK's lifecycle tests run behind RPC proxies that go down, swallow transactions, lie about state, or reproduce QIE's gas quirks.
- **Ten testnet scenarios, recorded with every transaction**, unwinds included ([campaign](docs/results/testnet/2026-11-27T1122Z/README.md)).
- **Eighteen defects that only live conditions exposed, each fixed with a test that fails without the fix.** The list is on the [Transparency page](https://landfall-nu.vercel.app/transparency) and in [`docs/validation`](docs/validation/README.md). Examples:
  - QIE's `eth_fillTransaction` returns intrinsic gas only.
  - QIE's receipts omit `effectiveGasPrice`.
  - The first mainnet fill never happened.
  - Public RPC providers throttled the hosted fillers.
- **No secret in the repository.** Keys live in a git-ignored `.secrets/`. A gitleaks pre-commit hook and a CI secret scan of the full history enforce it.

## What you still trust

Landfall is trust-minimized against the filler and against its own services. It is **not** trustless, and it does not remove QUSDC's custody risk. You still rely on:
- **QIE**, to include your claim within its window. Your browser and a keeper both retry, and a reveal is never attempted within five minutes of the deadline.
- **The endpoints your browser reads.** QIE Foundation operates QIE's only public EVM RPC endpoints. The client requires every endpoint to agree before revealing.
- **The issuers.** Circle for USDC. For QUSDC, two externally owned accounts control QIE's bridge and minting, which is disclosed in full in [`docs/security`](docs/security/settlement-guarantees.md).
- **Unaudited contracts, capped.** Nothing here is audited. The caps are immutable in the contracts.

## Run it from source

```bash
make build        # compile the contracts (Foundry, solc 0.8.28, evm_version shanghai: QIE rejects Cancun opcodes)
make test         # offline contract suites: fuzz, scenarios, invariants, golden vectors
make ts-test      # every TypeScript package
make validate     # the fork suites pinned to recent blocks, recorded under docs/results/fork-validation/
make web          # the site at http://localhost:5173
make hooks        # the pre-commit secret scan
node scripts/check-live.mjs   # every mainnet claim, read live
```

| Suite | Tests |
|---|---:|
| Contracts, offline: fuzz, scenarios, invariants, golden vectors | 42 |
| Contracts on mainnet forks: B1 Base, B4 QIE, B8 leaving QIE | 55 |
| Protocol: intent schema, ids, typed data (golden vectors) | 18 |
| SDK: the client lifecycle behind hostile RPC proxies | 41 |
| Filler, relayer and keeper, on local chains | 64 |
| Widget: HTML element, React, Vue, Angular | 15 |

It requires Foundry, Node 22 and pnpm. More commands, including deploying an escrow on a further chain, the reverse route, the filler on Cloudflare and the mainnet operations, are in [`docs/operations.md`](docs/operations.md).

## Deployment

**Mainnet (Stage 1):** 2 USDC per intent and 50 USDC open, immutable.

| Chain | Contract | Address |
|---|---|---|
| Base (8453) | `SourceEscrow` | [`0x35Ce2E5d44261Acd8be74d4F91775B545DE8461F`](https://base.blockscout.com/address/0x35Ce2E5d44261Acd8be74d4F91775B545DE8461F) |
| Ethereum (1) | `SourceEscrow` | [`0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716`](https://eth.blockscout.com/address/0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716) |
| Arbitrum One (42161) | `SourceEscrow` | [`0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716`](https://arbitrum.blockscout.com/address/0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716) |
| OP Mainnet (10) | `SourceEscrow` | [`0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716`](https://optimism.blockscout.com/address/0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716) |
| QIE (1990) | `DestinationExecutor` | [`0x814b14BAdE84d283f6c22677Ad424f581fb92940`](https://mainnet.qie.digital/address/0x814b14BAdE84d283f6c22677Ad424f581fb92940) |
| QIE (1990) | `ImoleAdapter` | [`0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716`](https://mainnet.qie.digital/address/0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716) |
| QIE (1990) | `DepartEscrow` (leaving QIE) | [`0x13cE00418DEF056B4f9564E6Dc6Bb2fB34476483`](https://mainnet.qie.digital/address/0x13cE00418DEF056B4f9564E6Dc6Bb2fB34476483) |
| Base (8453) | `DestinationExecutor` (leaving QIE) | [`0x13cE00418DEF056B4f9564E6Dc6Bb2fB34476483`](https://base.blockscout.com/address/0x13cE00418DEF056B4f9564E6Dc6Bb2fB34476483) |

Every contract is source-verified on Sourcify or the QIE explorer. Deployers reuse nonces across chains, so addresses coincide on *different* chains: always read an address together with its chain. Testnet addresses and Sureword's are in [`deployments/`](deployments/).

The hosted services are a filler, relayer and keeper per network and direction, each a Cloudflare Durable Object:
- [mainnet](https://landfall-filler-mainnet.truly-learning-app.workers.dev/v1/health);
- [mainnet, leaving QIE](https://landfall-filler-mainnet-depart.truly-learning-app.workers.dev/v1/health);
- [testnet](https://landfall-filler-testnet.truly-learning-app.workers.dev/v1/health);
- [testnet, leaving QIE](https://landfall-filler-testnet-depart.truly-learning-app.workers.dev/v1/health).

## The first 90 days

Targets, not results. They track the milestones the hackathon's second payout is measured on.

| Days | Milestone | Measured by |
|---|---|---|
| 1–30 | An independent review of the three contracts, then Stage 2 caps on a fresh deployment | The published review, the new addresses |
| 1–30 | The widget and SDK offered to QIE apps: Hackathon 3 projects, Imole, QIE ID resellers | Integrations live on mainnet |
| 31–60 | Three QIE apps taking payments through Landfall, and the first 100 paying wallets that aren't ours | The public ledger, and the chain |
| 31–60 | Rebalancing automated through QIE's official route, timed to cheap Ethereum gas | Recorded cycles |
| 61–90 | A second filler operator, and repeat users paying QIE IDs and apps | The public ledger |

**Sustainability.** Every fee covers its own network costs plus a margin, and the filler's books are public. Apps integrate for free. The business grows with volume, not with subsidies.

## Limits

1. **Unaudited and capped.** 2 USDC per intent, 50 USDC open, immutable, until an independent review.
2. **One filler today, ours.** It can delay you but never take your money: no fill means no reveal, and the lock refunds. Anyone could run another filler with the same code, but intents name the filler they accept.
3. **Small payments pay more in percent.** Gas to lock and redeem is a fixed cost per intent: 1.4% from OP at 0.5 USDC, about 4–5% from Base or Arbitrum at 0.2–0.5 USDC, and 7% from Ethereum at 1 USDC.
4. **Leaving QIE is Arrive only, to Base,** and takes two QIE transactions, because QUSDC has no signature-based transfer.
5. **QUSDC's custody is QIE's.** Landfall's hash time-lock cannot change who controls QIE's bridge.
6. **Public RPC endpoints.** The hosted fillers read through public providers, which rate-limit. Reads fall back across providers, and no money waits on them: a stalled filler means no fill, then a refund.
7. **Liquidity is ours, and finite.** The filler holds a few QUSDC on QIE and a few USDC on Base. A payment larger than what it holds is refused at the quote, before anything is signed.
8. **No outside users yet.** Every mainnet payment so far was made by our own test wallets.

## Roadmap

| When | What |
|---|---|
| Next | **An independent review, then higher caps.** The caps are immutable, so higher limits mean a new deployment, made only after review. |
| Next | **More QIE applications through adapters,** each fork-tested against the app's live contracts and shipped with the next executor version. |
| Then | **More fillers,** so intents can name any of several, and a public quote board between them. |
| Then | **Leaving QIE to every source chain,** not only Base, and Pay to a name on the way out. The QIE escrow already accepts any destination; each new one needs an executor, a filler and inventory there. |
| Then | **USDT in, QUSDC out.** Where a chain's USDT lacks the EIP-3009 signature Landfall uses, the payer gives one approval before the lock; the filler still delivers QUSDC. |
| Later | **Solana.** USDC on Solana through an escrow program with the same hash lock and permissionless refund. The contracts today are EVM-only, so this is a new program and a Solana signer in the widget. |
| Later | **Batch rebalancing through QIE's official route,** timed to cheap Ethereum gas: the filler already prices it ([`docs/economics`](docs/economics/README.md)). |

## Hackathon

- **Demo video:** [youtu.be/L5W-15oTZ_w](https://youtu.be/L5W-15oTZ_w).
- **Track:**
  - **Submitted under Developer Infrastructure & Tooling:** "SDKs, APIs, analytics, security, integrations". Landfall ships a widget and an SDK on npm, a public quote API, an adapter interface for QIE apps, and example apps in React, Vue and plain HTML.
  - **Also fits DeFi & Financial Infrastructure:** "Stablecoin payments, Remittance". Landfall moves real USDC into QIE and back, on mainnet.
- **On QIE, mainnet:** QUSDC, QIE IDs (both registries), QIE gas delivery and an independent QIE app (Imole), with 11 settled or refunded mainnet intents. Every one is checkable from the chain with `node scripts/check-live.mjs`.
- **Built during the hackathon:** every commit is from 2026-11-27 on; the build window ran 2026-08-01 to 11-30.
- **AI-assisted:** written with Claude Code. The design, the scope and every decision on what to deploy and spend were the author's.
- **Libraries and tools:** Solidity 0.8.28 with Foundry, forge-std and OpenZeppelin Contracts; TypeScript with viem, Hono and Vitest; React 19, React Router, Motion and Vite for the site; Cloudflare Workers and Durable Objects for the hosted fillers; Circle's CCTP, in the measured official route and to move our own wallets' USDC between chains.
- **Business model:** every intent's fee covers its real network costs plus a small margin (at least 0.002 USDC), and the filler's books are public. Merchants and apps integrate for free.

## Repository

| Path | What |
|---|---|
| `contracts/evm/` | `SourceEscrow`, `DepartEscrow`, `DestinationExecutor`, `QieNames`, `ImoleAdapter`; offline and fork suites |
| `packages/protocol/` | The intent schema, ids, secrets, typed data, chains and endpoints, byte-identical to the contracts |
| `packages/sdk/` | `@uselandfall/sdk`: the depositor's client (prepare, sign, track, the reveal rules in `decide.ts`, recovery files), with Landfall's addresses built in |
| `packages/widget/` | `@uselandfall/widget`: plain HTML, React and Next.js, Vue, Angular |
| `packages/testkit/` | Local chains and misbehaving RPC proxies |
| `services/filler/` | The filler, relayer and keeper: quotes, locks, fills, redeems, refunds, resubmits leaked claims; Node or Cloudflare |
| `apps/web/` | The site: send, track, recover, transparency, guided tour, docs, and the widget's `/embed` |
| `apps/cli/` | The CLI: send, resume, recover, find locks, refund, and the filler's recorded mainnet operations |
| `scripts/` | Deploy, verify, keys, fork validation, and `check-live.mjs` |
| `docs/` | Security model, economics, validation, and `results/`: every fork run, testnet campaign, baseline and mainnet intent |
| `examples/` | Sureword, a static checkout and an Imole top-up, all on the public widget |

## Contact

Partnerships, integrations and questions: [bossfemzy10@gmail.com](mailto:bossfemzy10@gmail.com).

## License

[MIT](LICENSE).
