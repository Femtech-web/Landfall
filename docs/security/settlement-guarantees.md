# Settlement guarantees

What Landfall guarantees, under exactly which conditions, and where those conditions can fail.

Landfall is **not** trustless and **not** unconditionally atomic across Base and QIE. It is trust-minimized against the
filler and against Landfall's own services. The guarantees below rest on stated assumptions about the two chains, the
QIE RPC the depositor relies on, and the depositor's own device.

## Terms

| Symbol | Meaning |
|---|---|
| `I` | The intent the depositor signed (one EIP-3009 `ReceiveWithAuthorization`, nonce = `id(I)`) |
| `s` | The 32-byte secret generated in the depositor's browser; `I.hashlock = sha256(s)` |
| `lockDeadline`, `fillDeadline` | Last moment the source lock, and then the QIE fill, can happen |
| `dstExpiry` (T2) | Last second a QIE claim is valid |
| `srcExpiry` (T1) | First second the Base refund is valid; `T1 − T2 ≥ minSettlementGap` (3 h) |
| `m` | The reveal margin: the widget never publishes `s` after `T2 − m` (5 min) |

## Guarantees enforced by the contracts alone

**G1 Authorization binding.**
- USDC leaves the depositor only through `SourceEscrow.lock` of the exact intent they signed.
- Any changed field changes the nonce, and USDC rejects the signature.
- The authorization can't be replayed as a `transferWithAuthorization`, and can't be consumed by anyone other than the escrow.
- Before submission, the depositor can cancel it with USDC's own `cancelAuthorization`.
- *Verified:* B1, real FiatToken v2.2 on a Base fork (`test_lock_rejectsEveryTamperedField`, `test_frontRun_*`, `test_depositor_canCancelBeforeSubmission`).

**G2 Source refund.**
- While `s` is unpublished, the locked USDC can go nowhere except back to `refundTo`.
- From `srcExpiry` on, anyone can trigger the refund; a caller other than the depositor earns at most the signed `maxRefundTip`.
- There is no owner and no other path.
- *Verified:* B1 (`test_refund_*`, `test_claim_atExpiry_fails`, `test_terminalStates_areFinal`).

**G3 Execute or deliver.**
- Once the fill exists, a claim included on QIE by `dstExpiry` with the correct `s` and at least `requiredClaimGas` always settles to the depositor's side, in one of two ways:
  - the intended action runs (Arrive, Pay to the bound address, or the adapter call); or
  - the QUSDC goes to the depositor's `fallbackRecipient`.
- **This is "execute or deliver", not "execute or refund".** A failed action doesn't return USDC on Base; it delivers QUSDC on QIE.
- The filler receives nothing on QIE from a settlement.
- Starving the claim of gas reverts it; it never selects the fallback.
- A name whose resolution differs from the address bound at signing is never paid.
- *Verified:* B4 on a QIE fork:
  - the live QIE ID contracts and a live Imole plan;
  - six hostile adapters;
  - starvation tests;
  - a mocked hijack of the name between fill and claim.

**G4 Recovery without Landfall.**
- Refunds on both chains are permissionless.
- Settlement needs only the intent and `s`, and anyone may submit it.
- Nothing requires Landfall's frontend, relayer or filler to keep running.

## Cross-chain guarantee (conditional)

**G5 The depositor is made whole** if, from the moment `s` first becomes visible to anyone, a claim carrying `s` is included on QIE before `dstExpiry`. All of the following must hold:

1. **Verify before reveal.** The widget publishes `s` only after it has read, from QIE, a fill whose id equals `id(I)`, and only if `now ≤ T2 − m`. `preview()` needs no secret, so the depositor can decline to reveal when the outcome would be a fallback. That turns "execute or deliver" into "execute or refund" whenever the depositor chooses.
2. **Honest QIE state.** The QIE view the widget verified against is truthful. QIE Foundation operates the only listed EVM RPC endpoints (rpc1/rpc2). *This is a trust assumption in QIE, the same party QUSDC's custody already requires users to trust.*
3. **QIE inclusion within `m`.** QIE neither halts nor censors the claim for longer than the margin after the reveal. The keeper resubmits any claim whose `s` it observes.
4. **Secret confidentiality until reveal.** `s` doesn't leave the depositor's device before it is published inside its own claim transaction. If `s` leaks before the fill, anyone can redeem the Base lock to the filler's payout address before the depositor has been paid.

**G6 The filler is made whole** if Base includes its `SourceEscrow.claim(id, s)` before `srcExpiry`. Because `T1 − T2 ≥ 3 h`, that needs Base to be live for some part of a window of at least three hours after the last possible QIE claim.

## Where the depositor can lose funds

| Failure | Condition violated | Mitigation |
|---|---|---|
| QIE RPC reports a fill that doesn't exist | G5.2 | Verify by id through both public endpoints and the explorer API; let users set their own RPC; disclose |
| QIE RPC accepts the claim, withholds it and leaks `s` | G5.2, G5.3 | Broadcast through every endpoint; keeper watches for `s`; disclose |
| QIE halts between reveal and inclusion past `T2` | G5.3 | Reveal margin `m`; disclose |
| Widget bug reveals after `T2 − m`, or before verifying the fill | G5.1 | The reveal rule is one pure function (`packages/sdk/src/decide.ts`), tested through the client lifecycle behind hostile RPC proxies |
| Malware on the depositor's device reads `s` before the fill | G5.4 | `s` kept in memory and the recovery file only; disclose |

## Outside Landfall entirely

QUSDC itself is backed by USDC held in QIE's Ethereum bridge and controlled by two externally owned accounts (B5):

| Key | Can |
|---|---|
| **A** `0x82e8…3Af2`, owner of both bridges | `release` any amount of the bridged USDC on Ethereum; `mint` any amount of WUSDC on QIE (convertible 1:1 to QUSDC through the vault); pause both bridges |
| **B** `0xe1ac…8D28`, QUSDC's `DEFAULT_ADMIN_ROLE` | Grant QUSDC's minting role to any address |

Landfall's hash time-lock does not remove this risk and must never be described as doing so.
