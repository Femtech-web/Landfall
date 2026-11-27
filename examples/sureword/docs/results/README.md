# Sureword evidence (2026-11-27)

**Every commitment here is a controlled test between our own labelled wallets.** None of it is customer activity.

| Role | Address | Key |
|---|---|---|
| Client (promisor) | `0x0cB45BFE6CD5C913f0929e1921020bc22c2590f2` | `.secrets/sureword-client.json` |
| Freelancer (beneficiary) | `0x69237Be0bd3dad8cC9415edF1A25C8E4e82755BD` | `.secrets/sureword-freelancer.json` |
| Landfall depositor (USDC on Base) | `0x95a1b342c975c04A26e5426a08a0803CC70b907D` | Landfall's tester wallet |

## Deployments

| Network | Sureword | Transaction | Fee | Cap (`maxHeld`) | Source |
|---|---|---|---|---|---|
| QIE mainnet (1990) | `0x35Ce2E5d44261Acd8be74d4F91775B545DE8461F` | [`0xd3e88fe3…b151`](https://mainnet.qie.digital/tx/0xd3e88fe36bf201e1c5b5a6b7ef8e3014e9efaaf372504e237c39408dd7fdb151), block 12,212,273 | 2,589,560 gas at 1.125 gwei = 0.0029133 QIE | 20 QUSDC | [verified on Blockscout](https://mainnet.qie.digital/address/0x35Ce2E5d44261Acd8be74d4F91775B545DE8461F) |
| QIE testnet (1983) | `0x4a22b78EA95A8F8A9590dC7a2F7834f533a157E9` | [`0xd25b2424…820e`](https://testnet.qie.digital/tx/0xd25b2424f50bb324c08c066a859c124a3b451633fd687377ceafefad6a9f820e), block ~10,006,571 | negligible (testnet gas costs 7 wei) | 1,000,000 test QUSDC | pending: the testnet explorer has not indexed the deployment block yet |

**Mainnet settings, read back from the chain:** token QUSDC `0x3F43…5DA5`; QIE's free and paid ID registries `0x8777…5018` and `0xCFBc…C6ED`; `totalHeld` 0.

**Address note:** the mainnet address equals Landfall's `SourceEscrow` on Base. The same deployer made both at the same nonce, on different chains; they are unrelated contracts.

## Testnet

### Browser run: the full Kept lifecycle, funded twice through Landfall's widget

Driven in a browser through the Sureword app's pages.
- Sureword was served locally and embedded Landfall's widget from a local Landfall (`VITE_LANDFALL_ORIGIN`), so each origin's dev wallet could sign.
- The widget code is the same code that is served publicly.

| Step | Transaction | Result |
|---|---|---|
| Arrive via the widget: 1.00 USDC on Base Sepolia → client (intent `0x9c5a4767…`) | lock [`0x5b640b5a…`](https://base-sepolia.blockscout.com/tx/0x5b640b5ac0bff0ad09ed0a310c0118baaef08f3ab2863d5de1b13f98f08d2fa8), fill [`0x035687c0…`](https://testnet.qie.digital/tx/0x035687c063e85ea523466a3d3cd691d7d93f260a1b5522ca396af5ed02a83f31), claim [`0x8260bd13…`](https://testnet.qie.digital/tx/0x8260bd13814e9413e326dfc9bbdc527ea0b3b2bae1475620bac0d309119675a5), redeem [`0xf7a6fc13…`](https://base-sepolia.blockscout.com/tx/0xf7a6fc13f237a452096c23576f060e856c6fa2698555adf62e47945262594044) | **Landed about 20 s after signing.** 0.986377 tQUSDC reached the client. The page heard `landed` and re-read the balance. The 0.01 QIE for gas went back to the sender: the defect below. |
| Client adds to reserve (approval, then deposit) | [`0xdcf16221…`](https://testnet.qie.digital/tx/0xdcf1622180876cc99b94b78a01fa9653af11cab0c91dcc606894569e514a8e2b) | Reserve 0.986377 |
| Client drafts and signs. The freelancer opens the link, the browser verifies the client's signature, and the freelancer signs and puts it on record | [`0x620cfdce…`](https://testnet.qie.digital/tx/0x620cfdce143c9398955ec3e1b46a1b16559cb80458753dcd4121659144a028b5) | Commitment `0xf6e6b5b8…2fe7`: 0.80, 50% backed (0.40 allocated) |
| Freelancer marks delivered | [`0x5c8b2d16…`](https://testnet.qie.digital/tx/0x5c8b2d16c713f75ec902a85b39d40e887bc1272ec79934a9844498afe6e68994) | Review window: 2 minutes |
| The client's wallet is short, so "Bring 0.80 from Base" opens the widget: 0.88 USDC → client (intent `0x3adb1de7…`) | lock [`0xe819484f…`](https://base-sepolia.blockscout.com/tx/0xe819484f87c517f601baecebe3c408d7230f86d0dfcb2be91acb1bc1a2ba2e61), fill [`0x57fc6388…`](https://testnet.qie.digital/tx/0x57fc6388df5143ac66d1c4f2cd5f6b5e6f13d3c59fc37ff36b9a0ac9e2453231), claim [`0xef191b9e…`](https://testnet.qie.digital/tx/0xef191b9eb7cf6022a50247491e320a0c20223fccb66199e5eb44836ef0d55e2d), redeem [`0x35db885e…`](https://base-sepolia.blockscout.com/tx/0x35db885e530b533943a6b5d6a421fe9e7ace0c8d0d378b7ca9080b171b9b8cb1) | **Landed in about 19 s.** The client received 0.863841 tQUSDC **and exactly 0.01 QIE**, with the fix applied. |
| Client pays 0.80 (approval, then pay) | [`0x58c7bc39…`](https://testnet.qie.digital/tx/0x58c7bc3901fb245a4698c4c9b49ee9c6342d5c019281a79230bb6b8bd17f1ba1) | **Kept**, before it fell due. The backing returned to the reserve. |

### Scripted runs (`pnpm scenario`, recorded as JSON)

| Outcome | File | What happened |
|---|---|---|
| Missed, then kept late | [`20261127T1446Z-testnet-missed.json`](20261127T1446Z-testnet-missed.json) | 0.50, 50% backed. Delivered, and the review and payment windows (60 s each) passed unpaid. **The freelancer settled: 0.25 of backing went to them, a miss was recorded, and 0.25 stayed owed.** The client withdrew free reserve and paid the remainder: **Kept late**. |
| Rejected | [`20261127T1447Z-testnet-rejected.json`](20261127T1447Z-testnet-rejected.json) | 0.20, 50% backed. Delivered, then the client rejected inside the window with a public reason hash. **Rejected**, and the backing returned to the client's reserve. |

Before signing, each run checks that the app's EIP-712 id equals the contract's `commitmentId`.

**Client's testnet record:** opened 3, kept 1, kept late 1, missed 1, rejected 1, volume kept 1.30.

## Mainnet

**Funding:**
- **Freelancer:** 0.02 QIE for gas from the deployer: [`0xccaac96c…`](https://mainnet.qie.digital/tx/0xccaac96cf2737d4eaec5cb09a0faee3e2ee12ac5a9d3ee07f979a0fdc1296ebf) (0.0000284 QIE).
- **Client:** funded only through Landfall. A mainnet Arrive of **0.40 USDC from Base** (intent `0xa24ee3d9…`) used Landfall's CLI, which runs the SDK with the gas fix. The production widget gets the fix at its next deployment.
  - Transactions: lock [`0x470375be…`](https://base.blockscout.com/tx/0x470375be095686b05b84b1fa9f2216a999b1400009ba13862fe2018c9194d053), fill [`0x211387ee…`](https://mainnet.qie.digital/tx/0x211387eea19afce16c556e664d462241639e3a7a6373840932db89c4570da0e2), claim [`0x46bfd837…`](https://mainnet.qie.digital/tx/0x46bfd837092bb77ea73e4757646dc040e03c6db7084777a61a0c789f60a032e4), redeem [`0x86979264…`](https://base.blockscout.com/tx/0x86979264f3278f66188b20af7bded765c1805c8c6b237209affe04de6f4026a1).
  - **Settled in 19.5 s.** The client received **0.380471 QUSDC and 0.02 QIE** and needed nothing else.
  - **Fee: 0.019529 USDC (4.9%).** The Base gas line was 0.012753 because Base gas was at 0.013 gwei, about twice the morning's level. That is inside the client's cap of 0.05 USDC.

### Scripted: missed, then kept late ([`20261127T1452Z-mainnet-missed.json`](20261127T1452Z-mainnet-missed.json))

| Step | By | Transaction | QIE |
|---|---|---|---|
| Approve the deposit | client | [`0x640a8b67…`](https://mainnet.qie.digital/tx/0x640a8b6791fe46cdfd769f79fb7ee1c6a164c6fba8e4aa6fdd4f0fa1aefe4431) | 0.0000528 |
| Add 0.10 to reserve | client | [`0x167c882e…`](https://mainnet.qie.digital/tx/0x167c882e2b5b345883f72fbdb8f8df6ec15a1585933bf9512cf27de69377311e) | 0.0001183 |
| Open: 0.20, 50% backed (`0x9fa154c5…`) | freelancer | [`0x32545abd…`](https://mainnet.qie.digital/tx/0x32545abd9d5ec3c10ef9813cd7e248901fcedb01a29980f6e7a4c6fab85d5a51) | 0.0002299 |
| Mark delivered | freelancer | [`0xdabb894d…`](https://mainnet.qie.digital/tx/0xdabb894ddc9985f920d174bd8cbce0fe106369b0aef75458f45affd06059783c) | 0.0000600 |
| **Settle the miss: 0.10 of backing to the freelancer** | freelancer | [`0x03d77c8b…`](https://mainnet.qie.digital/tx/0x03d77c8b8cde038b376b2b4af5ff2a5a3e904a9d5e21ffcbeeca19128394cb2a) | 0.0000912 |
| Approve the remainder | client | [`0x75890900…`](https://mainnet.qie.digital/tx/0x75890900b92269e6a8b70d999b74ef4ac3d84ceb92d855dc4bd1ed20f81353ab) | 0.0000528 |
| **Pay the remainder late: Kept late** | client | [`0xd6fca9b2…`](https://mainnet.qie.digital/tx/0xd6fca9b28c03b0e7d253172e697ecda75bbe0b3a34a8b8ddd582ce0efbc7ed4f) | 0.0001023 |

The run took 7 transactions, 0.000707 QIE in all, over 180 s; most of that was the windows.

### Browser run: Kept

| Step | By | Transaction | QIE |
|---|---|---|---|
| Approve, then add 0.05 to reserve | client | [`0x90b15fc2…`](https://mainnet.qie.digital/tx/0x90b15fc23aebfdb2a4a49483591fb5f218b3c7861765a8fcb0d7222bfa3e9bf8), [`0xf07c9e6a…`](https://mainnet.qie.digital/tx/0xf07c9e6a12ba7bc86c2bf40d78885fac40be71ecc61895144fec74ab18888d73) | 0.0000634 + 0.0001419 |
| Draft, both sign, open: 0.10, 50% backed (`0x21c218af…`) | freelancer submits | [`0xc8feb342…`](https://mainnet.qie.digital/tx/0xc8feb3429fc5f9d5a2d554e9feb3cd362af7ee756865425afe73eec22b9f267a) | 0.0002533 |
| Mark delivered | freelancer | [`0x4a57a9be…`](https://mainnet.qie.digital/tx/0x4a57a9be2e393b92ea744d1cd83da910fc77e98fb1525dbcb3e312c6e92a47be) | 0.0000720 |
| Approve, then pay 0.10: **Kept** | client | [`0x24cafe49…`](https://mainnet.qie.digital/tx/0x24cafe491cbbb216a744d6a404fd6aa63f27af771154727d90a02b671e969087), [`0xfebf31d7…`](https://mainnet.qie.digital/tx/0xfebf31d745e713841d7e6d53e24794b717f5a825eadea64c8bb3e092f640c9e3) | 0.0000634 + 0.0001278 |

### Mainnet state afterwards

| | Client | Freelancer | Sureword |
|---|---|---|---|
| QUSDC | 0.380471 → **0.030471** (wallet) + **0.05** free reserve | 0 → **0.30** | holds 0.05 of its 20 cap |
| Record | opened 2 · kept 1 · kept late 1 · missed 1 · volume kept 0.30 | none | none |

The freelancer's 0.30 is 0.10 of backing from the miss, plus 0.10 paid late, plus 0.10 paid on time.

## What building Sureword found

- **Landfall defect: the gas went to the wrong address** (fixed). An Arrive to another address sent its QIE for gas back to the sender, not to the recipient.
  - The first testnet widget run above shows it.
  - The SDK now sends the gas to the Arrive's recipient. The second testnet run and the mainnet funding show the fix.
  - Details: `docs/validation/README.md`.
- **Index lag.** A node can serve a receipt before its logs. The commitment page now re-reads its history.
- **Phone layout.** The header overflowed at phone width. It now wraps; every page measured 390 px wide at a 390 px viewport.
