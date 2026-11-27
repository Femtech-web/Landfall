# Getting native QIE for gas: field notes (2026-11-27)

**Label: real-world, mainnet onboarding.** These are one person's notes. The project owner is an experienced crypto user, starting from a funded Bybit account, trying to put about 20 QIE (about $3) on QIE mainnet to pay gas. That is the same first step every new QIE user faces before they can move a single QUSDC. It is a dated record of what happened, not a survey of all users. Durations are filled in as the attempt completes.

## What happened

| # | Step | Result |
|---|---|---|
| 1 | Look for QIE on the exchange already in use (Bybit) | **Not listed.** A second exchange account is needed. |
| 2 | Choose an exchange that lists QIE | MEXC, LBank and XT list QIE/USDT. Their 24-hour volumes are thin (see the market data below). |
| 3 | Register on MEXC, complete identity verification (KYC), enable 2FA | Done. |
| 4 | Check MEXC's QIE network support | MEXC supports **native QIE** deposits and generates a QIE deposit address. Deposits need **20 network confirmations**. |
| 5 | Withdraw QIE to the filler address | **Blocked: a 24-hour withdrawal restriction followed a password change.** The withdrawal network can't even be selected until it expires. |
| 6 | Meanwhile | Fund Base USDC and Base ETH from Bybit (Base is supported there). |

So after one new exchange account, KYC and 2FA, the owner still holds no QIE, and at least 24 hours have passed. Nothing in this path is specific to Landfall. It is what any Base or Ethereum user meets before their first QIE transaction.

## The backup route: wQIE on BNB Smart Chain (verified on-chain 2026-11-27)

| Step | Detail |
|---|---|
| 1 | Withdraw USDT and a little BNB (for BSC gas) from Bybit to your own wallet, on BNB Smart Chain. |
| 2 | Swap USDT → wQIE on PancakeSwap v2. wQIE on BSC is `0x775acf0fae2b97789ea58e775789925ade06b867`. Pair `0xD66879d4…5458` holds **773 USDT / 4,842 wQIE** ($0.1597 per wQIE). Buying about 20 wQIE moves the price about 0.4%, plus the 0.25% swap fee. |
| 3 | Bridge wQIE → native QIE with the token bridge at bridge.qie.digital, BNB Chain → QIE. Its contract is `0x5A9808d9…81Bc` on BSC and QIE; the backend is `bsc.qie-bb.qie.digital`. |

- **Backing.** On QIE, `0x1e41a39c…e897` holds **23,463.5 native QIE**, matching the **23,456.1 wQIE** total supply on BSC. Every BSC wQIE is backed by QIE locked on QIE.
- **Activity.** The QIE-side contract emitted **9 events in the 90 hours** before this check. The latest was 2026-11-26 17:47 UTC.
- **Trust.** The bridge release is operated by QIE's backend, a custodial release. That is acceptable for buying about $3 of gas, and it is one more party to trust.

This route works, but it adds a third network (BSC), a second gas token (BNB), a DEX swap and a bridge. That is four or more transactions before the first QIE one.

### Measured run of the BSC route (2026-11-27, `2026-11-27T1155Z-qie-via-bsc.json`)

Run from the filler's wallet with `landfall ops acquire-qie-bsc --bnb 0.0065`, after the owner withdrew BNB from Bybit to it on BNB Smart Chain.

| Step | Time (UTC) | Transaction | Fee |
|---|---|---|---|
| Swap 0.0065 BNB → 22.7998 wQIE (PancakeSwap v2) | 11:55:10 | `0x360f211e…a99ba` | 0.0000061 BNB |
| Burn wQIE through QIE's token bridge | 11:55:12 | `0x95952fa7…8bb4f` | 0.0000023 BNB |
| 22.7998 native QIE released to the same address on QIE | 11:56:16 | (bridge backend) | 0 (bridge fee 0) |

- **Time:** 69 s from the swap to QIE on QIE mainnet, after one Bybit withdrawal.
- **Price:** effectively $0.161 per QIE (the market price) on about $3.67 of BNB; about $0.005 of BSC gas.
- **The catch:** none of this worked without already knowing:
  - that wQIE exists on BSC;
  - which pool to use;
  - that the bridge burns rather than locks, with no recipient parameter.

  We had to read the bridge app's bundle and the chain to find out.

## Market data behind the difficulty (CoinGecko and on-chain, 2026-11-27)

| Venue | Pair | 24h volume |
|---|---|---|
| LBank | QIE/USDT | $216 |
| MEXC | QIE/USDT | $25 |
| XT | QIE/USDT | $7 |
| PancakeSwap v2 (BSC) | wQIE/WBNB, wQIE/USDT | $29, $10 |
| Uniswap v2/v4 (Ethereum) | wQIE/WETH, wQIE/USDT | $7, $8 |

QIE's public faucet is testnet only. No mainnet gas grant program was found (searched 2026-11-27).

## What this means for Landfall

The "gas drop" exists because of steps 1–5. With Landfall a user signs once on Base and arrives with QUSDC **and** enough QIE for their first transactions. The QIE is paid for inside the fee (the quote itemizes it), so nobody subsidizes it.

Someone still has to hold QIE: the filler. Its operator does this acquisition once, in bulk, instead of every user doing it alone. That is the same division of labour as a currency exchange desk.

## To complete

- [x] BSC route: measured above (69 s, about $0.005 gas, at market price).
- [ ] When the MEXC restriction lifts: the withdrawal networks offered, the fee, the minimum, and the time from request to arrival on QIE.
- [ ] Total elapsed time from "decide to get QIE" to "QIE at the filler address".
