# Baseline: reaching QIE today vs. with Landfall

A fair comparison. Every route starts with the **same asset**, USDC (or dollars) on Base or on an exchange, and ends with the **same outcome**: a QUSDC payment completed on QIE mainnet, with QIE gas in hand where the route requires it. Each column is filled only from a measured run, with its transactions linked, and is labelled with when it was measured. Nothing is estimated in a "measured" cell.

| Metric | Official route (B3) | Gas via BSC | Gas via MEXC | **Landfall** |
|---|---|---|---|---|
| Starting point | USDC on Base | BNB on Bybit | USD on Bybit | USDC on Base |
| Accounts to open | 0 | 0 | 1 exchange (+KYC, 2FA) | 0 |
| Networks touched | Base, Ethereum, QIE | BSC, QIE | exchange, QIE | Base (QIE delivered) |
| Gas tokens needed | ETH (Base), ETH (Ethereum), QIE | BNB | — | **none** |
| User signatures | **7** (+1 to pay a name) | 2 (swap, bridge) + an exchange withdrawal | exchange UI only | **1** |
| On-chain transactions by the user | **7** | 2 | 0 (exchange withdrawal) | **0** (the relayer submits; the browser's one-time key claims) |
| Fees paid | ≈ $1.02 Ethereum gas (at a 2.1 gwei spike; ≈ $0.03 at 0.05 gwei) + ≈ $0.002 Base + ≈ $0.00003 QIE | ≈ $0.005 BSC gas | *pending* | *mainnet fee, itemized* |
| Wall-clock time | **≈ 25 min 40 s** (20 min Circle attestation + 4 min 51 s QIE bridge operator), measured 2026-11-27 | **69 s** after the BNB arrived | ≥ 24 h (withdrawal hold after a password change) | *mainnet pending; testnet median 17 s* |
| Where it can stall | CCTP attestation; the bridge's operator `release`; buying QIE | swap liquidity; the bridge's backend release | KYC; withdrawal holds | the filler's inventory; refunds on Base if no fill |

The friction log, one person's real attempt: [`2026-11-27-getting-qie-gas.md`](2026-11-27-getting-qie-gas.md). The official route, step by step: [`2026-11-27-official-route.md`](2026-11-27-official-route.md).

**Method.**
- The official route runs from the filler's own wallets, so its QUSDC becomes the filler's starting inventory and nothing is spent twice. The gas routes buy the QIE the filler needs anyway.
- Each run records every transaction hash, its fee and its timestamp in a dated file in this folder.
- The Landfall column comes from the Stage 1 live loop on mainnet: Arrive, Pay a QIE ID and an Imole installment, with 2 USDC caps.
