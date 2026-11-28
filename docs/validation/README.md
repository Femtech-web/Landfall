# Validation

Blocking checks run before any mainnet deployment. The free checks (B1, B4, B5) are done; the paid checks (B2, B3, B7) are specified below for the owner to execute or authorize.

| # | Check | Cost | Status |
|---|---|---|---|
| B1 | Source escrow against real USDC (Base fork) | free | **Passed:** 20/20, Base block 62,693,026 |
| B4 | Destination executor against QUSDC, QIE ID and Imole (QIE fork) | free | **Passed:** 31/31, QIE block 12,195,126 |
| B5 | Review of the verified QUSDC contracts | free | **Done:** findings below |
| R1 | Cross-chain adversarial scenarios (offline) | free | **Passed:** 20/20 |
| R2 | Stateful invariants I1–I3, I6–I8, I12 (offline) | free | **Passed:** 9 invariants × 256 runs × 16,384 calls |
| R3 | Golden vectors: contracts ↔ TypeScript | free | **Passed:** 17/17, byte-identical ids, digests and signatures |
| R4 | SDK client lifecycle on two local chains, behind misbehaving RPC proxies | free | **Passed:** 13 integration + 19 unit, stable across repeated runs |
| T | Testnet rehearsal: Base Sepolia → QIE testnet, before any real money | free (faucets) | **Run 2 passed 10/10**; runs 3–4 in progress (see below) |
| B2 | Acquire native QIE for filler gas | ~$3 | Prepared |
| B3 | Official onboarding journey, measured end to end | ~$10–20 | Prepared |
| B6 | Outreach: Imole, QIE | free | Drafts ready |
| B7 | First live loop on mainnet | ~$2 | After B2/B3 and contract review |

Reproduce B1 and B4: `make validate`, or pin a recorded run with `BASE_FORK_BLOCK=62693026 QIE_FORK_BLOCK=12195126 make validate`. Recorded output: [`docs/results/fork-validation/`](../results/fork-validation/).

---

## B1: SourceEscrow against Circle's FiatToken v2.2 on Base

`test/fork/base/SourceEscrow.base.t.sol`, real USDC `0x8335…2913`, forked at Base block 62,693,026.

| Property | Result |
|---|---|
| `receiveWithAuthorization` with `nonce = id(intent)` pulls exactly the signed amount, and the consumed 3009 nonce is the intent id | pass |
| Each of 12 altered fields (filler, payout, executor, refund address, tip, amount out, fallback, recipient, name, hashlock, expiry, salt) is rejected by USDC with `invalid signature` | pass |
| The signature can't be replayed as `transferWithAuthorization`, and only the escrow can consume it (`caller must be the payee`) | pass |
| Resubmission is rejected; a submission by a stranger produces the identical lock | pass |
| An expired authorization fails; the depositor can cancel a signed intent before submission with `cancelAuthorization` | pass |
| **ERC-1271 smart-wallet depositors work** through the `bytes signature` overload; a wrong owner is rejected | pass |
| Hash time-lock: claim pays `fillerPayout` only with the secret and before expiry; refund only from expiry; a stranger refund earns at most the tip; a self-refund pays no tip; terminal states are final | pass |
| Caps, window ordering, chain id and escrow address enforced | pass |

**A test bug caught in review:** `vm.expectRevert` attached to a `DOMAIN_SEPARATOR()` call made while evaluating the arguments, not to `lock`. Fixed by computing signatures before setting the expectation. The tamper test now asserts the exact USDC error, not just any revert.

## B4: DestinationExecutor against QIE mainnet state

`test/fork/qie/DestinationExecutor.qie.t.sol`, forked at QIE block 12,195,126. Real QUSDC `0x3F43…5DA5`, QIE ID metadata contracts (free `0x8777…5018`, paid `0xCFBc…C6ED`) and Imole `0xae65…d8AD`.

| Property | Result |
|---|---|
| QIE ID resolution from a contract: paid ID `anish.qie` and free ID `wpugv8076.qie` resolve; an unknown name (free returns `""`, paid reverts) is "not found"; address parsing is strict | pass |
| Arrive: the fill funds the ephemeral claimant at fill time; the claim delivers QUSDC and the gas drop | pass |
| Pay: the bound resolution is paid; a different resolution, an unresolvable name, or **a resolution changed after the fill** (mocked) is never paid and goes to the fallback; `preview` reports the change before reveal | pass |
| Imole live plan 1: an oversize payment pays exactly the remainder, the plan becomes `PaidOff`, the residual reaches the fallback and the allowance resets; a partial installment pays exactly; a missing plan falls back, and `preview` warns first | pass |
| Hostile adapters (reverting, gas-burning, return bomb, greedy, donating, reentrant) can't block settlement, take more than the allowance, underflow accounting, or settle another intent | pass |
| A gas-starved claim (Pay and Action) **reverts instead of falling back**, stays claimable, and a keeper resubmits successfully | pass |
| Window boundaries: a claim is valid at `dstExpiry`; a refund only after it; terminal states are final | pass |
| Fill validation: only the named filler; exact `msg.value`; deadline; no duplicates; chain, executor and token routing; malformed actions rejected | pass |
| A gas drop to a contract that rejects native transfers is held and withdrawable without affecting settlement | pass |
| Conservation: executor balances return to zero across executed, fallback and refunded intents | pass |

Findings from building B4:
- **QIE's EVM is Shanghai-level:** TSTORE, TLOAD and MCOPY are invalid opcodes; PUSH0 and the sha256 precompile work. The contracts compile for `evm_version = shanghai`.
- **A griefing vector, fixed before testing.** A claimant with the secret could starve the QIE ID lookup inside its try/catch and force the fallback. Each lookup now gets a fixed gas budget (`QieNames.LOOKUP_GAS`), and `claim` checks `requiredClaimGas` before settling.
- **Imole's fee wallet** (`treasury`) is the plan-1 installer's own wallet, so a payment's fee and installer share land in the same place. The test measures both cases.

## B5: the contracts behind QUSDC

Sources fetched with `make sources` (verified on Blockscout, solc 0.8.20).

| Contract | Behaviour relevant to Landfall |
|---|---|
| `EthereumBridge` `0xA2c2…EB28` (Ethereum) | `lock(amount)`: permissionless; credits **the sender's own address** on QIE; pausable. `release(user, amount, txId)`: **owner only, no proof required**, with replay protection by `txId`. |
| `QIEStablecoinBridge` `0x774C…F5aE` (QIE) | `mint(to, amount)`: **owner only, unbounded**, pausable. `burn(amount, nonce)`: user exit to Ethereum. |
| `WUSDC` `0xA6d5…26cb` | Mint and burn only by the bridge above |
| `QUSDVault` `0xdC20…3D45` | `depositAndMint(amount)`: **permissionless, 1:1, no caps, fees or pause**; mints to the sender. `burnAndWithdraw`: permissionless 1:1 exit to WUSDC. `invariantHolds()` = true at review time (locked 8,883.288928 = QUSDC supply). |
| `QUSDC` `0x3F43…5DA5` | Plain ERC-20, 6 decimals; mint and burn by `VAULT_ROLE` (held by the vault). **No pause, blocklist, fee-on-transfer or permit.** |

Who controls what: the two EOAs A and B in [`settlement-guarantees.md`](../security/settlement-guarantees.md#outside-landfall-entirely).

**Implications for Landfall:**
- The filler can mint inventory with no gating.
- A bridge pause by key A would stop replenishment and exits, but not settlement of already-filled intents.
- QUSDC transfers have no hooks or blocklist, so the executor's balance-delta checks are sufficient.
- QUSDC still needs native QIE gas for every action.

---

## R1: cross-chain adversarial scenarios

`test/scenario/CrossChain.t.sol` runs both legs on one EVM, switching `block.chainid` between Base and QIE for each call. Every test maps to a guarantee or condition in [`settlement-guarantees.md`](../security/settlement-guarantees.md). Tests ending in `_Unsafe` show the loss that occurs when a stated condition is violated, proving that condition matters.

| Scenario | Outcome |
|---|---|
| Arrive, Pay a QIE ID and an application action, end to end | the depositor pays on Base; the recipient, name owner or application receives on QIE; the filler is repaid |
| No fill / late fill (G2) | the depositor never reveals; anyone refunds them from `srcExpiry` (minus at most the tip) |
| The action fails after reveal (G3) | delivered to the fallback; the filler is repaid ("execute or deliver") |
| Preview warns and the depositor declines (G3) | both legs unwind; each side is whole ("execute or refund" by choice) |
| The name is re-pointed after signing; a front-runner copies the secret (G3) | the new address is never paid; the outputs can't be redirected |
| Reveal at the last second (G6) | the filler still redeems within the 3 h settlement gap |
| Exact, non-overlapping boundaries on both chains | claim ≤ `dstExpiry` < refund; claim < `srcExpiry` ≤ refund |
| A reveal inside the margin is refused (G5.1) | the client rule holds |
| **Reveal after `dstExpiry` (`_Unsafe`, G5.1)** | the depositor loses: the reveal rule is load-bearing |
| A starved claim, resubmitted by a keeper (G5.3) | settled before expiry |
| **The claim is never included before expiry (`_Unsafe`, G5.3)** | the depositor loses: the QIE inclusion assumption is load-bearing |
| The secret leaks before the fill (G5.4) | with an honest filler the depositor is whole; **without one (`_Unsafe`) they lose** |
| A Base reorg drops the lock after the fill | filler risk only; the lock re-lands from the still-valid authorization |
| No double spend across legs; the redemption pays only the intent's filler | holds |

## R2: stateful invariants

Handlers drive random sequences of locks, fills, claims (correct and wrong secrets), refunds (depositors and strangers), QIE ID re-pointing and time jumps against mock tokens that reproduce FiatToken's EIP-3009 rules. **Coverage probe:** across 41 runs, every source run reached claims and 24 reached refunds; 39 destination runs reached settlements and refunds, so the invariants hold over real state changes.

| Invariant | Meaning |
|---|---|
| I1 | The escrow's USDC equals `openAmount` equals locked minus claimed minus refunded; `openAmount` equals the sum of Locked entries |
| I2 / I7 | Every lock or fill passes through its states at most once, in order |
| I3 | Redemptions pay only the intent's filler payout |
| I6 | The executor holds exactly the QUSDC and native gas drops of fills still open |
| I8 | Settled value reaches only the depositor's side, exactly; the filler regains only refunds |
| I12 | No adapter allowance survives a settlement |
| Caps | The open exposure never exceeds the deployment cap |

## R3: golden vectors

`test/unit/GoldenVectors.t.sol` writes [`fixtures/golden/intents.json`](../../fixtures/golden/intents.json) with Arrive, Pay and Action intents, their ABI encodings, ids, the 3009 digests and the signatures of a fixed test key. `packages/protocol` reproduces every value with viem: encodings, ids, Base USDC's domain separator, digests and the **identical deterministic signature**. Integers are serialized as decimal strings, because a 0.05 QIE gas drop (5×10¹⁶ wei) exceeds JavaScript's safe-integer range.

## R4: SDK client lifecycle (`packages/sdk`)

The depositor-side client runs against two anvil chains (Base 8453, QIE 1990) with the real contracts. It talks to QIE through two JSON-RPC proxies that can go down, swallow broadcasts, or fabricate `eth_call` results. Every proxy records request bodies, so the tests can prove where the secret travelled.

| Lifecycle event | Result |
|---|---|
| Arrive, Pay a QIE ID, an application action | settle in one signature. **The secret appears only inside `eth_sendRawTransaction` of the claim**: never in a quote, the relayer submission, an `eth_call` or gas estimation (the claim gas limit comes from `requiredClaimGas`, not `eth_estimateGas`) |
| Refresh or closure after signing | a new client over the same browser storage resumes and settles |
| Closure before submission | the authorization expires and nothing moves |
| Device change | a verified recovery file (id, hashlock, claim key and action data checked on import) finishes the intent elsewhere |
| Lost local state | the lock is found from `Locked` events by the depositor's address alone, and any account refunds it after expiry |
| Interrupted connection | with a QIE endpoint unreachable (below quorum) the client waits and reveals nothing |
| Interrupted claim | a swallowed broadcast leaves the session `revealing`; the identical signed claim is retried until it settles |
| Malicious endpoint | a fabricated fill on one endpoint is caught by cross-checking: the client halts, secret unsent |
| Declined fallback | a name repointed after signing: the preview warns, the client never reveals, both legs unwind |
| Offline until too late | a fill first seen inside the reveal margin is never revealed |

Unit tests cover every branch of `decide()`, the client's single safety function (including the exact margin boundary, and a claim triggered by a leaked secret), plus recovery-file tamper detection and storage-write failure.

## T: testnet rehearsal (gate before real money)

A free run of the whole system on public testnets: the contracts, the production filler/relayer/keeper service, the SDK and the web app with real wallets. Mainnet funds stay on the exchange until it passes.

**What the testnets offer (checked 2026-11-26):**
- **Base Sepolia (84532):** Circle's test USDC `0x036C…CF7e`, FiatToken v2 with EIP-3009. **Its EIP-712 domain name is `"USDC"`, not mainnet's `"USD Coin"`.** The SDK had hard-coded the mainnet name, so every testnet signature would have failed. Fixed: domains are per chain, and the client now checks the configured domain against the token's on-chain `DOMAIN_SEPARATOR` before preparing any intent (`DomainMismatch`, covered by a test).
- **QIE testnet (1983):**
  - Same EVM profile as mainnet: sha256 and PUSH0 work, TSTORE is invalid. Gas costs 7 wei, blocks take about 4.3 s.
  - **Only `rpc4testnet` and `rpc5testnet` answered; rpc1, 2, 3 and 6 timed out.**
  - The QIE ID contracts, QUSDC and Imole **don't exist on testnet**, so the rehearsal uses our mock QUSDC, mock QIE ID resolvers and stand-in application adapters. The real integrations remain covered by the mainnet-fork suite (B4).

**What it adds beyond the fork and local suites:**
- real public RPC behaviour (down endpoints, latency, log ranges, mempool responses);
- real block times on two live chains, which give the latency numbers the UX and timeouts depend on;
- real wallets signing the 3009 authorization in the web app, including an ERC-1271 smart wallet;
- the service running unattended through real-time refunds;
- a full dress rehearsal of deployment, source verification and evidence capture, so the mainnet deploy is a replay.

**What it can't cover**, and so stays on mainnet with Stage 1 caps:
- QUSDC and the official bridge baseline (B3);
- live QIE ID names and Imole;
- acquiring native QIE (B2);
- the hackathon's mainnet requirement.

**Testnet parameters:**
- `SourceEscrow` on Base Sepolia: maxAmount 50 USDC, minClaimWindow 2 min, minSettlementGap 10 min, maxLockDuration 1 day. Refund paths complete in about 15 min instead of 3 h 40.
- `DestinationExecutor` on QIE testnet with mock QUSDC, two mock QIE ID resolvers (a test name such as `bola.qie`), a well-behaved stand-in adapter and a reverting adapter.

**Faucets (owner, a few clicks; no money):**

| Address | Base Sepolia ETH | Base Sepolia USDC | QIE testnet QIE |
|---|---|---|---|
| deployer `0x4aD9…C08D` | yes | | yes |
| operator `0x9eE4…35Ba` | yes | | yes |
| filler `0xa118…A04d` | | | yes |
| tester `0x95a1…907D` | **none needed (gasless)** | yes, via Circle's faucet at faucet.circle.com | |

**Campaign (recorded under `docs/results/testnet/`):** at least 30 intents across Arrive, Pay and Action, plus injected failures:
- no fill, leading to a refund;
- a declined preview;
- a forced fallback;
- a swallowed claim;
- browser restart and device change through the SDK;
- one endpoint down.

Record signatures, completion times, failures and refunds.

**Exit criteria:**
- every intent ends `settled`, `refunded` or `expired` as designed;
- every balance reconciles;
- nothing unexpected happens.

Then B2, B3 and B7 on mainnet.

**Results (2026-11-27), label: testnet.** Each run is recorded in `docs/results/testnet/<stamp>/`, with every transaction.

| Run | Result | Notes |
|---|---|---|
| First live intent | settled | About 19 s from submission to settlement. It exposed the lock race and the QIE `eth_getLogs` range limit, both fixed. |
| `2026-11-27T0823Z` | 6/10 | Four failures before signing: three public Base Sepolia RPC timeouts, and an RPC error misread as "not a QIE ID". Nothing was locked in those four. Both unwinding scenarios passed. |
| `2026-11-27T0834Z` | **10/10** | Rerun after the fixes. Includes the declined preview, refunded by the keeper, and the no-fill refund sent by a third party. |
| Browser run | settled in 29 s | The web app with a dev EIP-6963 wallet: pay `bola.qie` 1 USDC. |

**Defects found only on live networks, each fixed with a test that fails without the fix:**
- **QIE `eth_fillTransaction`.** QIE nodes implement it but return only the intrinsic gas, so keeper refunds prepared by viem reverted out of gas.
  - The engine also logged those reverted refunds as done.
  - Fixes:
    - the QIE transport refuses the method, so viem falls back to `eth_estimateGas`;
    - every service write must confirm success;
    - refund eligibility uses chain time, not local time.
  - A proxy that emulates the quirk reproduces the failure in the service tests.
- **Name lookups.** A transport error during a QIE ID lookup was read as "not a QIE ID". Now only a revert means not found; outages raise `NetworkUnavailable`.
- **RPC fallback.** A single public Base Sepolia endpoint timed out. Every chain now has an ordered fallback list in `@landfall/protocol`, used by the SDK, CLI, service and web app.
- **Reveal scanner.** With endpoints at different heads, the cursor could skip a block. The scanners now trail the head by 3 blocks, and settled fills are reconciled by id.
- **CORS.** Hono matched `["*"]` literally, which blocked browsers. An API test now covers it.
- **Browser fetch.** The SDK called a detached `fetch`, which browsers reject.
- **Mainnet ledger.** QIE mainnet receipts omit `effectiveGasPrice` for legacy transactions, so the filler stored no gas price and `/v1/economics` failed. It now falls back to the transaction's own price and repairs older records (`docs/results/mainnet/2026-11-27-stage1.md`).
- **Leaving QIE: the redemption ran out of gas** (reverse route, testnet, 2026-11-27). On a departure the filler's source chain is QIE, and its source transport did not have the `eth_fillTransaction` guard its QIE destination transport has. Source writes on QIE now get the guard, 1.3× headroom and legacy type; the departure test runs through the quirk proxy and times out without the fix (`docs/results/testnet/2026-11-27-depart`).
- **Leaving QIE: acceptance waited a minute** (reverse route, mainnet, 2026-11-27). The leaked-claim keeper read every destination block in full while holding the engine's lock: cheap on QIE, slow on Base. It now reads blocks only once a claim key behind an unsettled fill has sent a transaction; the departure test asserts no whole-block reads when nothing leaked.
- **Leaving QIE: the mainnet ledger failed on Base's L1 fee** (reverse route, mainnet, 2026-11-27). Without viem's OP-stack formatter, `l1Fee` stayed a hex string. Base now uses viem's definition, the fee is coerced and stored records repaired; the test proxy emulates Base's receipts.
- **Health checks timed out on a stale market, and the first fix stalled quotes** (mainnet, 2026-11-27). Once the 60 s market cache expired, the next health check or quote waited for a full refresh: up to 8 s, mostly 1,024 blocks of Ethereum fee history. The web app treated more than 6 s as offline, and the web app now waits 12 s. The first fix refreshed in the background after the request had answered. Cloudflare cancels such I/O, so the refresh never settled and quotes hung. Now the caller that starts a refresh waits for it, others get the recent reading, a refresh unsettled after 20 s is abandoned, and the alarm keeps prices warm. Two tests cover a slow and a hung refresh.
- **The hosted fillers were throttled** (mainnet, 2026-11-28). Public RPC providers behind Cloudflare rate-limit the Worker zone as a whole. Four fillers ticking every 3 s while idle, endpoint-ranking pings and retries on every 429 got it throttled; the mainnet filler's reads timed out and its timers leaked until Cloudflare refused more, stalling quotes for hours. Fixed: adaptive ticking (3 s while an intent is open, 30 s idle), no retries on a rate-limited endpoint, providers mixed per chain, health cached and every read bounded. A test covers a stalled endpoint.
- **Gas for someone else's Arrive** (found by building Sureword on the public widget, 2026-11-27).
  - An Arrive to another address sent its QUSDC to the recipient, but the QIE for gas went back to the sender (`gasDropTo` was the fallback recipient). The recipient, who needs the gas, got none.
  - Fix: in the SDK, an Arrive's gas now goes to its recipient by default, with an explicit `gasDropTo` override. Contracts are unchanged: the executor never reverts on a native send and holds a refused one for the recipient to pull.
  - The SDK test fails without the fix.

## B2: acquire native QIE (owner executes)

**Goal:** about 20 QIE (~$3) at the filler address on QIE mainnet (chain 1990). This covers fill gas, about 350 claim-gas grants and gas drops.

Try in order, and record the exchange or route, network label, fees, minimum, and time from purchase to arrival:

1. **Exchange withdrawal.** Buy QIE/USDT on MEXC, LBank, BingX or XT. Withdraw to the filler address and note the withdrawal network the exchange offers (QIE mainnet vs a wrapped token).
2. **wQIE on BNB Chain → QIE token bridge.** Swap on PancakeSwap v2 (wQIE `0x775a…b867`, thin liquidity), then bridge with the "QIE Bridge" tab at bridge.qie.digital (BSC → QIE). Needs BNB for gas.
3. If neither works, ask QIE directly. The difficulty is itself baseline evidence.

**Expected:** native QIE balance ≥ 20 at the filler address. **This blocks** B3's mint step and every fill.

**Status (2026-11-27).** The full field notes are in [`docs/results/baseline/2026-11-27-getting-qie-gas.md`](../results/baseline/2026-11-27-getting-qie-gas.md).
- **Route 1 (MEXC).** Account, KYC and 2FA are done, and MEXC supports native QIE deposits (20 confirmations). Withdrawals are blocked for 24 hours after a password change.
- **Route 2 (BSC), verified on-chain as a backup:**
  - the PancakeSwap v2 wQIE/USDT pair holds 773 USDT and 4,842 wQIE;
  - BSC's 23,456 wQIE supply is backed by 23,463.5 native QIE locked on QIE (`0x1e41…e897`);
  - the bridge processed 9 events in the last 90 hours.
- **Route 3.** Ask QIE for a small mainnet gas allocation; the draft is under B6. No public mainnet gas program was found.

## B3: official onboarding journey (owner executes, $10–20)

Measured against the same starting asset and outcome Landfall targets: **USDC on Base → pay a `.qie` name**. Run it from the filler EOA so the QUSDC becomes starting inventory. Record every signature, network switch, gas balance needed, fee and timestamp.

| Step | Chain | Action | Expected |
|---|---|---|---|
| 1 | Base → Ethereum | Move $15 USDC (CCTP through a bridge UI) | USDC on Ethereum; needs ETH on Base and on Ethereum |
| 2 | Ethereum | `USDC.approve(EthereumBridge 0xA2c2…EB28, amount)` | signature 1 on Ethereum |
| 3 | Ethereum | `EthereumBridge.lock(amount)` | `Locked` event; note T0 |
| 4 | QIE | Wait for `QIEStablecoinBridge.Minted` to the same address | historical median 334 s; if nothing after 15 min, use the official UI's claim and note it |
| 5 | QIE | Add the QIE network; native QIE from B2 | network switch |
| 6 | QIE | `WUSDC.approve(QUSDVault 0xdC20…3D45, amount)` | |
| 7 | QIE | `QUSDVault.depositAndMint(amount)` | QUSDC balance = amount; `invariantHolds()` still true |
| 8 | QIE | `QUSDC.transfer(<resolved address of a .qie name>, 1 QUSDC)` | the payment Landfall does in one Base signature |

**Output:** a measured table (signatures, chains, gas tokens, fees, minutes) under `docs/results/baseline/`, with every transaction hash. Measured values stay separate from Landfall's targets until Landfall's own runs exist.

## B6: outreach (drafts)

**QIE: a small mainnet gas allocation** (developer Telegram, Discord or info@qie.digital)

> Hi QIE team. We're building Landfall for Hackathon 3.0: users holding USDC on Base sign once and arrive on QIE with QUSDC **and** gas, pay a QIE ID, or pay an Imole installment. It's live on testnet with recorded runs, and the mainnet Stage 1 deployment is next.
>
> Our filler needs about 20 QIE on mainnet to deploy and to fund the gas it delivers to users. Users pay for that gas in the fee; nothing is subsidized. Getting it ourselves has been slow: QIE isn't on Bybit, MEXC holds withdrawals for 24 h after a password change, and the BSC route needs BNB, a swap and a bridge. That is exactly the onboarding gap Landfall closes for everyone else.
>
> Could you send a small allocation to `0xa1185f9266AB006501D7809d71741cD6b00fA04d`? Happy to share the repo and evidence. Thank you!

**Imole** (`Onegeex/IMOLE`, GitHub issue or X):
> We're building Landfall for QIE Hackathon 3.0: one signature with USDC on Base completes an action on QIE. Your `ImolePAYG.pay` accepts payment from any address, so we built an adapter that pays a plan installment from Base (fork-tested against your live plan 1). Could we make one real $1 payment to a plan you choose, with your consent, and cite it in both submissions? We won't create plans or activity in your contract ourselves.

**QIE** (Discord / Telegram):
1. Is a third-party route into QUSDC welcome?
2. Does the relayer process `lock` without the app's `/claim` call?
3. Are there plans to move bridge and QUSDC admin control from single keys to a multisig?
4. Which network do exchange withdrawals of QIE use?
5. Is the prize paid in USDT (forum post) or QIE tokens (terms)? Please confirm in writing.

## B7: first live loop (after B2, B3 and a review of the contracts)

Deploy Stage 1:
- `SourceEscrow` on Base: maxAmount $2, maxOpen $50, minClaimWindow 10 min, minSettlementGap 3 h, maxLockDuration 2 days.
- `DestinationExecutor` + `ImoleAdapter` on QIE.

Then run, recording every hash on both chains:

1. **Arrive, $0.50:** expect `Executed` and QUSDC plus gas drop at the depositor.
2. **Pay `.qie`, $0.50:** expect `Executed` to the bound address.
3. **Forced fallback:** Pay with a deliberately wrong bound address; expect `RecipientChanged` and delivery to the fallback.
4. **Refund:** lock $0.50 with no fill; after `srcExpiry` (about 3 h 40 min), a third party refunds; expect the depositor paid minus the tip.

**Total exposure:** about $2 plus gas.
