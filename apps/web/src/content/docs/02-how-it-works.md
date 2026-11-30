# How it works

## The intent

Everything you agree to sits in one struct, and its id is the EIP-3009 nonce you sign:

| Part | Fields |
|---|---|
| Route | source chain and escrow, destination chain and executor, the filler and its payout address |
| Source leg | depositor, USDC, `amountIn`, `refundTo`, the most a third-party refunder may keep as a tip |
| Destination leg | QUSDC, `amountOut`, the gas drop and who receives it, the claim key's gas, the claimant, your fallback address |
| Action | Arrive (a recipient), Pay (a QIE ID and the address it resolved to), or Action (an adapter, the hash of its call data, a gas limit) |
| Timing | `validAfter`, `lockDeadline`, `fillDeadline`, `dstExpiry`, `srcExpiry` |
| Hashlock | `sha256(secret)`; the secret is generated in your browser |

Changing any field changes the id. USDC then rejects your signature, so nobody can lock a different intent with it.

## The sequence

Base stands for whichever source chain you pay from: Base, Ethereum, Arbitrum or OP Mainnet. Each has its own escrow with the same rules.

1. **Prepare.** Your browser asks the filler for a quote, generates the secret and a one-time claim key, and saves both before you sign.
2. **Sign.** One EIP-712 signature: `ReceiveWithAuthorization` for exactly `amountIn`, payable only to the escrow, with the intent id as the nonce.
3. **Lock (Base).** The relayer submits the lock and pays the gas. The escrow pulls the USDC and records the hashlock and expiry.
4. **Fill (QIE).** The filler deposits `amountOut` QUSDC and your gas drop in the executor, and funds the claim key with just enough gas.
5. **Verify, then claim (QIE).** Your browser reads the fill on every QIE endpoint. It reveals only if all of them agree on a fill that matches the intent, and only while enough of the claim window remains. The claim is signed by the one-time key, with its gas limit taken from `requiredClaimGas` rather than an estimate, so no RPC sees the secret before the claim is broadcast.
6. **Settle.** Arrive pays the recipient. Pay resolves the name again and pays it only if it still resolves to the address you signed. Action approves exactly `amountOut` to the adapter, calls it, and revokes the allowance. Any part that cannot be honoured is delivered to your fallback address.
7. **Redeem (Base).** The filler uses the secret, now public, to collect your USDC before `srcExpiry`.

## What the fee pays for

Every quote itemizes its fee, and your browser refuses a quote whose parts don't add up to what it would sign.

| Line | What it covers |
|---|---|
| Base gas | The relayer's lock and the filler's redemption on Base, including the L1 data fee |
| QIE gas: delivery | The filler's fill transaction on QIE |
| QIE gas: your claim | The grant to your one-time claim key, sized from QIE's live gas price; what is unused stays with that key |
| QIE for gas | Only if you asked for it: QIE delivered to your own address |
| Rebalancing | Moving repaid USDC from Base back to QUSDC on QIE in bulk (Base → Ethereum → QIE bridge) |
| Margin | The filler's margin |

Network lines are priced from live mainnet prices: Chainlink ETH/USD on Base, QIE/USD, and both chains' gas prices. They carry a 1.5× safety factor against moves before the fill.

The client caps the fee at the larger of 1% and 0.05 USDC. A filler re-prices every intent it receives and refuses one whose fee no longer covers its costs.

## Windows

| Window | Testnet sandbox | Mainnet Stage 1 |
|---|---|---|
| Lock after signing | 5 min | 10 min |
| Fill after locking | 5 min | 5 min |
| Claim window after the fill deadline | 10 min | 25 min |
| Settlement gap (time for the filler to redeem after the claim window) | 11 min | 3 h |
| Never reveal later than | 5 min before the claim window closes | 5 min before the claim window closes |

## Every way an intent can end

| Ending | When | What you hold |
|---|---|---|
| **Landed, executed** | The fill matched and your claim executed | The output on QIE, as intended |
| **Landed, delivered** | The action refused, or the name changed, and you accepted delivery | QUSDC at your fallback address on QIE |
| **Refunded** | No fill arrived, or you declined a fallback, and `srcExpiry` passed | Your USDC back on Base (a third-party refunder may keep up to the signed tip) |
| **Expired** | The authorization was never used before `lockDeadline` | Your USDC, untouched |

## "Execute or deliver", not "execute or refund"

Once the secret is public, the filler can collect on Base, so settlement on QIE can no longer refund you on Base. Settlement therefore guarantees one of two outcomes: the intended action runs, or the QUSDC is delivered to you. Before revealing, your browser asks the executor for a `preview` of the outcome; the preview needs no secret. If the preview says the action would fail and you did not accept delivery, the browser never reveals, and both legs unwind into a refund.

## Leaving QIE

The same protocol runs the other way: QUSDC on QIE out to USDC on Base, on mainnet with the same caps. Roles swap chains: the escrow is on QIE, and the filler fills and you claim on Base.

| | Arriving on QIE | Leaving QIE |
|---|---|---|
| You authorize | one EIP-3009 signature; the relayer locks and pays the gas | `approve` for exactly the amount, then `lock`, two QIE transactions you send yourself |
| Escrow | `SourceEscrow` on Base, Ethereum, Arbitrum or OP Mainnet | `DepartEscrow` on QIE: only the depositor can lock, only inside the lock window |
| Delivery | QUSDC, plus QIE for gas | USDC on Base, plus ETH for gas |
| Your claim | on QIE, with a one-time key the filler funds in QIE | on Base, with a one-time key the filler funds in ETH |
| Refund | on the source chain after expiry, by anyone | on QIE after expiry, by anyone |

QUSDC has neither EIP-3009 nor a permit, which is why leaving takes two transactions instead of a signature. Everything after the lock is unchanged: the secret stays in your browser until every Base endpoint shows the fill, and the recovery file finishes or unwinds it from any device. The Base executor resolves no names and allows no adapters, so a departure is always an Arrive.
