# Reverse route on testnet: leaving QIE (2026-11-27)

**Label: testnet.** QIE testnet → Base Sepolia, test tokens: Landfall's testnet tQUSDC on QIE and Circle's test USDC on Base Sepolia. The same intent, hashlock and refund rules as the forward route, run the other way round.

## What is different when leaving QIE

QUSDC has neither EIP-3009 nor a permit, so the depositor cannot authorize a pull with a signature. They send two transactions on QIE instead: `approve` for exactly the amount, then `DepartEscrow.lock(intent)`. The escrow accepts a lock only from the intent's depositor and only inside the intent's lock window, the same bounds an EIP-3009 authorization enforces. From the lock on, the protocol is unchanged:
- the filler fills on Base and funds a one-time claim key in ETH;
- the browser reveals inside its own claim once every Base endpoint shows the fill;
- the filler redeems the QUSDC on QIE with the revealed secret;
- after expiry, anyone refunds the depositor on QIE.

The Base executor is the same `DestinationExecutor`, deployed over USDC with no name registries (`NoNames`) and no adapters, so a departure is always an Arrive. A separate filler service (`landfall-filler-testnet-depart`) runs the route with its own operator key, so the two directions never share a nonce.

## Before mainnet: the fork gate (B8)

`DepartEscrow` against the real QUSDC on a QIE mainnet fork, with the Stage 1 caps it would be deployed with: 4/4 at block 12,218,840 (`docs/results/fork-validation/*-qie-depart-escrow.txt`). The tests cover:
- a lock and claim that move exactly the amount, using up the approval exactly;
- a third party's refund after expiry, which pays the tip and returns the rest;
- the 2 QUSDC cap, the depositor-only rule and the lock window;
- a lock without an approval, which moves nothing.

## Deployment

| Chain | Contract | Address | Transaction | Verification |
|---|---|---|---|---|
| QIE testnet (1983) | `DepartEscrow` | `0xF0fC3eb5aCD9e15E66bf1513464553D364A0e1d1` | [`0x9785dadb…7ef7`](https://testnet.qie.digital/tx/0x9785dadbfe49aa337207398688bcdcc165a5dca38728840bee6ea83638867ef7) | pending (`scripts/deploy/verify-depart.sh testnet`) |
| Base Sepolia (84532) | `NoNames` | `0x62B29Ac7B8caa343C02d3b6A0C9Bf41CAE08dc2F` | [`0xa22206a9…f9f9`](https://base-sepolia.blockscout.com/tx/0xa22206a9d2688d9083fa41728fa13dd420b48a8d227e3c2df5c4793ddbb2f9f9) | Blockscout: verified |
| Base Sepolia (84532) | `DestinationExecutor` (USDC, no adapters) | `0x13cE00418DEF056B4f9564E6Dc6Bb2fB34476483` | [`0xebbc37e4…dc62`](https://base-sepolia.blockscout.com/tx/0xebbc37e4fa2541ac21ef720a8a0ce71c450d004b27780f21b975798c9ae3dc62) | Blockscout: verified |

Filler: `https://landfall-filler-testnet-depart.truly-learning-app.workers.dev` (`/v1/health` reports `"direction": "depart"`). Operator `0x7eBC04c4d97b29E4B54e6C49fA3a43ECa94806AE`.

## Runs

| | Run 1: CLI | Run 2: this web app |
|---|---|---|
| Intent | `0x764b822b…cbe9` | `0xe7f979ae…2200` |
| Depositor | tester `0x95a1…907D` | a throwaway testnet wallet `0x7B2f…Bdbb`, injected into the page as an EIP-6963 wallet |
| Approve on QIE | [`0x8564125d…`](https://testnet.qie.digital/tx/0x8564125d433e197985497399b8fcc88d490cf9b9c7ebeb04b3decaa837aa7723) at 0 s | [`0x1aa5ef04…`](https://testnet.qie.digital/tx/0x1aa5ef04fcf4438bf8a0fff534deab989931db6e7822be9403d46d316fa7d445) at 0 s |
| Lock on QIE | [`0xa62d89b8…`](https://testnet.qie.digital/tx/0xa62d89b8bdd4c3e3f7211c6bf514916910c61861f974dcb85fac86c83e748249) +4 s | [`0x19283e50…`](https://testnet.qie.digital/tx/0x19283e50605db50e92bed190d6feb7b50fb7d25d65bcdf1a8a48d1a7ff57777b) +5 s |
| Fill on Base Sepolia | [`0x024e7243…`](https://base-sepolia.blockscout.com/tx/0x024e724383606bd6124142c5bb800d96fcd8fcb6a7bc3778650eed8024765052) +16 s | [`0x62b4bde0…`](https://base-sepolia.blockscout.com/tx/0x62b4bde0bd5f20a19cef70212917d98b775bedee60e6e7782d35851b4c845987) +16 s |
| Claim on Base Sepolia: **settled** | [`0xbaeac38e…`](https://base-sepolia.blockscout.com/tx/0xbaeac38ee61bb3aa4963573e8d913caab0d74c88089063af7ccef36daa1beb2c) **+19 s** | [`0x46218ee2…`](https://base-sepolia.blockscout.com/tx/0x46218ee226550676e5372e1b4ed7b863fcfc101e310316616f921aa4b12399da) **+51 s** (see below) |
| Redeem on QIE | [`0x946ed721…`](https://testnet.qie.digital/tx/0x946ed7211b6c2c39e5f074f876ef93fa5b81e58342c38788612783befd6d7598) after the incident's fix | [`0x07f951af…`](https://testnet.qie.digital/tx/0x07f951af7b5d820db093478286e092e8cd6a325547ca233619dab6859e52eaa9) +57 s |
| Delivered | 0.970139 USDC and 0.00001 ETH | 0.970142 USDC and 0.00001 ETH |

Times are block timestamps from the approval. Afterwards the escrow's `openAmount` read 0, and the tester's Base Sepolia USDC had risen by exactly 0.970139 (2.0075 → 2.977639).

**Run 2's claim waited 35 s for inclusion.** The browser broadcast it at +16 s and rebroadcast the same signed transaction every 4 s until it was mined. Its price was 0.006 gwei against a steady 0.005 gwei base fee: the same price that run 1's claim was included at within 3 s. This was Base Sepolia's ordering, not underpricing. The claim window is 10 minutes after the fill deadline, and the client stops revealing 5 minutes before it, so nothing was at risk.

**The fee: 0.029861 USDC (2.99%)**, priced at mainnet-equivalent costs. The lines are QIE gas for the redemption 0.000024, Base gas for the fill 0.003171, the claim key's ETH 0.008023, the ETH delivered 0.016643, and the margin 0.002. There is no rebalancing line: the USDC is paid out on Base, where the forward route's repayments accumulate.

## Incident: the first redemption on QIE ran out of gas

**What happened.** Run 1 settled, but the filler's redemption on QIE kept failing. The filler wrote to its source chain through a plain HTTP transport. That was correct while the source was always Base or Ethereum; on a departure the source is QIE. QIE nodes answer `eth_fillTransaction` with the intrinsic gas only, so viem prepared every redemption with too little gas. The operator sent 37 transactions that ran out of gas, one per tick, before the fix was live.

**Impact.** No funds were at risk: the secret was public, the lock was the filler's to redeem, and it had hours before expiry. The failed attempts cost under 1e-11 testnet QIE. On mainnet, at about 1.35 gwei, each would have cost about $0.000005, repeated every 3 s.

**Fix.**
- When the source is QIE, the filler's source transport refuses `eth_fillTransaction`, as its QIE destination transport already did.
- Source writes are estimated with the same 1.3× headroom and sent as legacy transactions. The redemption used 52,082 of the 86,687 gas it was given.
- The departure test now reaches QIE through the test proxy with QIE's quirks: intrinsic-only `eth_fillTransaction`, estimates scaled to 0.85, and receipts without `effectiveGasPrice`. Without the fix the test never redeems and times out; with it, it passes. Filler tests: 61/61.

**Lesson.** The same quirk has now bitten in two places. A chain's quirks belong to the chain, not to the role it happens to play.
