# The official route, measured on mainnet (2026-11-27)

**Label: mainnet.** 8 USDC on Base → QIE's official stablecoin path → 8 QUSDC on QIE. It was run from Landfall's filler wallet with `landfall ops official-route --usdc 8` (and `ops vault-mint` for the last step, see below), so the QUSDC became the filler's starting inventory. Every time below is a block timestamp.

| Time (UTC) | Chain | Step | Transaction | Fee |
|---|---|---|---|---|
| 12:15:53 | Base | approve USDC → Circle CCTP TokenMessenger | [`0xe7895b0c…`](https://base.blockscout.com/tx/0xe7895b0c8c8a82fc412f6381d65dee826861d444c95428daa2fa6ffcf36def7d) | 0.00000033 ETH |
| 12:15:55 | Base | CCTP `depositForBurn` 8 USDC → Ethereum (standard) | [`0x84bede2b…`](https://base.blockscout.com/tx/0x84bede2ba0152c53e058f00004640c07f0a3577da275127c008ee2a87b7f6986) | 0.00000066 ETH |
| | | *waiting for Circle's attestation (Base finality): **20 min 4 s*** | | |
| 12:35:59 | Ethereum | CCTP `receiveMessage` (mint USDC) | [`0xc66e4576…`](https://etherscan.io/tx/0xc66e4576fc84b3fa23811e68cc5abe77bc135c6b34aaf0d0b392aba99b397d75) | 0.00036051 ETH |
| 12:36:11 | Ethereum | approve USDC → QIE `EthereumBridge` | [`0xaffdd266…`](https://etherscan.io/tx/0xaffdd266ad4603bdeccd13a5fd930fcc413a518cbef8aaeaad01e8c0bd3e8d26) | 0.00011811 ETH |
| 12:36:23 | Ethereum | `EthereumBridge.lock(8 USDC)` | [`0x7e226620…`](https://etherscan.io/tx/0x7e22662077331a1a462dcaeb574f7892e19888f090dd63935e596264bc2afbbb) | 0.00011074 ETH |
| | | *waiting for QIE's bridge operator: **4 min 51 s*** | | |
| 12:41:14 | QIE | WUSDC minted to the filler (by the bridge operator) | [`0xda94162d…`](https://mainnet.qie.digital/tx/0xda94162d071e09aff8cb7ddfd2060356368ade1f00775c411bd2b4c0345c1806) | — |
| 12:41:32 | QIE | approve WUSDC → vault: **failed** (our tooling bug, below) | [`0x69b04801…`](https://mainnet.qie.digital/tx/0x69b0480115914dcf2246692b60960af66675f29037c38a07dd0b13ed35e8aa1c) | 0.0000291 QIE |
| 12:44:10 | QIE | approve WUSDC → `QUSDVault` | [`0x32690b1a…`](https://mainnet.qie.digital/tx/0x32690b1a76a767ffe649d7ec60bea39438505a74f29af063f48edada03412aff) | 0.0000634 QIE |
| 12:44:14 | QIE | `QUSDVault.depositAndMint` → **8 QUSDC** | [`0x06fd8d48…`](https://mainnet.qie.digital/tx/0x06fd8d488eb0fb2e37888ffcadd9bb2e011e48d22f64f5956779106c9c7020bd) | 0.0001057 QIE |

**Totals:**

| | Measured |
|---|---|
| Wall clock, first transaction to QUSDC | **28 min 21 s**. This includes 2 min 38 s lost to our tooling bug; the route itself took about **25 min 40 s** |
| Of which waiting on Circle | 20 min 4 s |
| Of which waiting on QIE's bridge operator | 4 min 51 s |
| Transactions signed by the user | **7**: 2 on Base, 3 on Ethereum, 2 on QIE |
| Gas tokens needed | **3**: ETH on Base, ETH on Ethereum, QIE |
| Gas paid | Base about $0.0017; **Ethereum 0.00058936 ETH, about $1.02**; QIE about 0.00017 QIE, about $0.00003 |
| Fees to bridges | 0: CCTP standard transfers are free, and QIE's bridge charges none |
| Exchange accounts needed for the gas tokens | **2** in our case: Bybit (ETH on Ethereum and Base, BNB) and MEXC or the BSC route, because Bybit doesn't list QIE. A user whose exchange lists QIE needs one |

**Ethereum gas was a spike.** The Ethereum leg cost about $1.02 because its base fee rose from 0.049 gwei at 11:37 UTC to 2.1 gwei at 12:37 UTC, just as the transactions landed. At the earlier base fee the same three transactions would have cost about $0.03. A user crossing on a different hour pays a different price; the filler, which controls when it rebalances, can wait (`--max-eth-base-fee`).

**The best case is faster than our run.** We used Circle's free standard transfer, which waits for Base finality. Circle's Fast Transfer charges 0.01% from Base and attests in seconds ([Circle: fees](https://developers.circle.com/cctp/concepts/fees)). With it, the same seven transactions would take roughly 6 minutes, most of it QIE's bridge operator. Quote that, not 26 minutes, as the fair comparison. The transaction count, the three gas tokens and the QIE-gas errand stay the same either way.

**Our failure, recorded rather than hidden.** The first QIE approve was sent through plain viem, which prepares transactions with QIE's `eth_fillTransaction`. QIE answers that with the intrinsic gas only, so the approve ran out of gas and reverted. Landfall's filler already guarded against this. The CLI now uses the same shared transport guard (`qieHttp` in `@landfall/protocol`), and the retry succeeded.

**Not counted above, but part of the journey for a new user:**
- finding ETH on Ethereum and QIE for gas before starting (see [`2026-11-27-getting-qie-gas.md`](2026-11-27-getting-qie-gas.md));
- adding QIE to a wallet;
- for "pay a `.qie` name", one more QIE transaction after this.
