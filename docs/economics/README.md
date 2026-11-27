# Economics: does Landfall pay for itself?

Landfall subsidizes nothing. Every cost an intent creates is priced into its fee, itemized in the quote and checked by the user's browser before they sign. This document validates that claim. Where a number is a projection it says so. The live answer comes from the filler's own ledger of receipts (`GET /v1/economics`, shown in the Evidence center).

## The fee model (`services/filler/src/pricing.ts`, `market.ts`)

| Line | What it pays for | Priced from |
|---|---|---|
| Base gas | The lock (≈ 275k gas) and the filler's redemption (≈ 90k), plus Base's L1 data fee | Base gas price and `GasPriceOracle.getL1FeeUpperBound`; Chainlink ETH/USD on Base |
| QIE gas | The fill (≈ 210k; 260k for an action) | QIE gas price; QIE/USD (MEXC, then CoinGecko) |
| Claim grant | QIE sent to the depositor's one-time claim key: what `requiredClaimGas` reserves for the kind, plus 250k overhead, at 2× the gas price | QIE gas price; never returned |
| Gas delivered | 0.02 QIE (mainnet) to the depositor, **only when requested** (Arrive by default) | QIE/USD |
| Rebalancing | This intent's share of one cycle moving repaid USDC back to QUSDC: Base CCTP burn, Ethereum receive + approve + bridge lock, QIE approve + vault mint | Live gas on all three chains; the cycle cost is spread over a $25 batch |
| Margin | max(0.1%, 0.002 USDC) | — |

**Refund tip (unwinds only).**
- **What it is.** If an intent unwinds, whoever sends the Base refund keeps `maxRefundTip` out of the depositor's refund. That is what makes refunds happen for depositors who hold no ETH.
- **How it's sized.** From the refund's own gas (about 70k on Base) ×3, between $0.002 and $0.05: about **$0.002 today**. It is no longer 5% of the amount.
- **Why it changed.** The ledger's first unwind showed the old rule taking $0.025 for $0.004 of gas, from a depositor who might be the victim of the filler failing to fill.

Network lines carry a 1.5× safety factor. The gas units are measured on the live testnet deployment: locks used 271.6k–272.1k gas, fills 206.9k (Arrive, Pay) and 255.2k (Action).

### Today's mainnet quotes (computed by the production code, 2026-11-27)

Market at the time: ETH $1,725.72 (Chainlink); QIE $0.1612 (MEXC); gas on Base 0.006 gwei, QIE 1.125 gwei, Ethereum 0.052 gwei.

| Intent | Fee | Network | Gas delivered | Rebalancing | Margin |
|---|---|---|---|---|---|
| Arrive $2.00 | $0.0149 (0.74%) | $0.0059 | $0.0032 | $0.0038 | $0.0020 |
| Arrive $1.00 | $0.0130 (1.30%) | $0.0059 | $0.0032 | $0.0019 | $0.0020 |
| Arrive $0.50 | $0.0121 (2.41%) | $0.0059 | $0.0032 | $0.0009 | $0.0020 |
| Pay $2.00 | $0.0117 (0.59%) | $0.0060 | — | $0.0038 | $0.0020 |
| Pay $1.00 | $0.0099 (0.99%) | $0.0060 | — | $0.0019 | $0.0020 |
| Action $2.00 | $0.0118 (0.59%) | $0.0060 | — | $0.0038 | $0.0020 |

## Validations

**Quote expiry. Three independent layers.**
1. The browser refuses an expired quote before it generates a secret or asks for a signature. Test: `quote checks › refuses an expired quote`.
2. The filler re-prices every submitted intent against the live market. It allows the network part to have moved by a quarter since the quote; anything beyond that is rejected as "fee does not cover the costs". Test: `validateIntent › tolerates network costs moving a little…`.
3. The signed authorization itself dies at `lockDeadline`: 10 minutes on mainnet, 5 on testnet.

**Stale prices. Fail expensive, never cheap.**
- **Freshness.** Readings are cached for 60 s. A Chainlink answer older than 2 h counts as a failure.
- **On failure.** A failed source reuses its last good value for up to 30 minutes, then a conservative stand-in: ETH $6,000, QIE $1, high gas.
- **The guarantee.** A test proves a dead feed can only *raise* every cost line, never lower one. The worst case is a refused quote, never a loss.
- **Visibility.** Degraded sources are named in `/v1/health` and in every quote's `prices.degraded`.
- **Tests:** `test/market.test.ts` (4).

**Actual versus estimated costs. The ledger.**
- **What it records.** Every transaction the filler pays for writes its receipt into the intent's ledger: `gasUsed`, effective gas price, Base L1 fee and any native value sent.
- **The comparison.** `/v1/economics` sets each line's quoted amount against what was actually paid, for completed intents.
- **Valuation.** Testnet gas units are valued at mainnet gas and token prices ("mainnet-equivalent"), because testnet gas prices are artificial. Mainnet uses its own receipts ("actual").
- **Tests:** `test/economics.test.ts` (5), plus assertions on the real receipts in the end-to-end service tests.

**Failed transactions. Booked, not hidden.**
- A mined-but-reverted transaction still costs gas, and it lands in the ledger's `failed` line.
- The two live incidents so far, valued at today's mainnet prices:
  - the 30 reverted keeper refunds of the `eth_fillTransaction` bug: 21,576 gas each, about $0.000004 each;
  - the out-of-gas fill: 211,888 gas, about $0.00004.
- On Base, a reverted lock would cost about $0.004. All three bugs that caused failures are fixed with failing-first tests.

**Rebalancing. Measured cheap in gas, so the real constraints are time and trust.**
- **Gas.** One cycle costs about **$0.0315** at today's prices: 0.126% of a $25 batch, 0.031% of $100.
- **Time.** CCTP's standard transfer waits for Base finality, and QIE's Ethereum bridge releases after a median 334 s.
- **Trust.** Two externally owned accounts control the QUSDC bridge (see `docs/security`).
- **Sizing.** Inventory must cover the deposits that arrive while a cycle is in flight.
- **Measurement.** The B3 baseline run executes one real cycle and replaces these figures with measured ones.

## First ledger reading (testnet, mainnet-equivalent, 2026-11-27 ~11:30 UTC)

Campaign 6 ran against the Cloudflare-hosted filler: 8 intents completed and settled, with 1 still open at the time of reading (an unwind waiting out its window). The figures below come from the filler's receipts, as served by `/v1/economics`.

| Line (8 completed intents) | Quoted in fees | Actually paid | Actual / quoted |
|---|---|---|---|
| Base gas | $0.0455 | $0.0307 | 67% |
| QIE gas | $0.0005 | $0.0003 | 67% |
| Claim grants | $0.0015 | $0.0001 | 9% |
| Gas delivered | $0.0065 | $0.0065 | 100% |
| Failed transactions | — | $0.0000 | — |

**Totals:** fees earned $0.0773, costs paid $0.0408. **Net $0.0364**; **$0.0291 after reserving $0.0073 for rebalancing.**

**Reading it honestly:**
- **Gas lines.** The 67% on the gas lines is exactly the 1.5× safety factor (1/1.5), so the measured gas units match the estimates, and the buffer is what the factor buys.
- **Claim grants.** The 9% is a testnet artefact. QIE testnet charges 7 wei per gas, so the grant actually sent falls to its 0.0001 QIE floor, while the fee prices the grant mainnet would need. On mainnet the two are the same amount.
- **Margin.** Per completed intent, the fee was about $0.0097 and the actual costs about $0.0047. The difference covers the $0.002 margin, the rebalancing reserve and the unused safety buffer.
- **What's still missing.** The mainnet live loop will repeat this with "actual" valuation, and the official-route run will replace the projected rebalancing cost with a measured one.

## Break-even (a projection)

- The filler's own costs are covered per intent by construction. Its margin is the profit.
- At Stage 1's floor margin ($0.002 per intent), a $5/month Workers plan needs about **2,500 intents a month** to break even.
- At larger sizes the proportional margin dominates: a $100 intent earns $0.10.
- Capital is the real input. Inventory (QUSDC on QIE) turns over once per rebalancing cycle, and the margin is the return on it.
- Stage 1 caps intents at $2 by design, so Stage 1 proves correctness and unit economics, not scale.
