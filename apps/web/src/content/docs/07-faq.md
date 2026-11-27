# FAQ

**Is Landfall trustless?**
No. It is a hashlocked exchange with a filler, trust-minimized against the filler and against Landfall's own services. It still relies on QIE including your claim within its window, on the endpoints your browser reads from, and on the issuers of USDC and QUSDC. The [security model](/docs/security) lists every assumption.

**Did Landfall invent cross-chain swaps?**
No. Hashlocked swaps and intent-based fillers are well established. Landfall's contribution is fitting them to QIE: delivery into QIE IDs and QIE applications, gas included, recovery without any server, and the checks that QIE's endpoints and QUSDC's custody require.

**Why do I not need ETH on Base?**
You sign an authorization. The relayer submits the lock and pays its gas, and the filler funds the claim on QIE.

**Why QUSDC and not USDC on QIE?**
QUSDC is the stablecoin QIE applications accept. Landfall delivers what the destination uses.

**What does it cost, and who pays for gas?**
You pay one fee in USDC, itemized before you sign, and it covers every cost the intent creates:
- Base gas for the lock and the filler's repayment, including Base's L1 data fee.
- QIE gas for the delivery.
- The gas grant to your browser's one-time claim key.
- The QIE delivered to you for gas, if you asked for it.
- 0.25% for moving repaid USDC back to QIE in bulk.
- A 0.1% margin, at least 0.002 USDC.

Network costs are priced from live mainnet conditions: Chainlink's ETH/USD on Base, the QIE price, and both chains' gas prices. The sandbox quotes the same way, so it shows what mainnet would charge.

Nobody subsidizes an intent and nothing needs topping up for users. The filler fronts liquidity and gas on QIE and is repaid with your USDC on Base minutes later. Like any market maker or bridge relayer, it periodically moves that USDC back to QIE in bulk. The rebalancing line is that cost.

**Do I have to take the QIE for gas?**
No. Arrive includes it by default, because landing on QIE without gas is the problem it solves. For Pay and Actions it is off by default, and you can switch it on if you plan to transact on QIE afterwards. Either way the review shows exactly what it costs.

**What are the Stage 1 limits on mainnet?**
At most 2 USDC per intent and 50 USDC open at once, fixed in the contracts. Raising them means a new deployment.

**Can I leave QIE the same way?**
Yes: QUSDC on QIE out to USDC on Base, on mainnet and testnet, with the same intent, hashlock, refunds and Stage 1 caps. Choose **From QIE** on the Send page. One difference: QUSDC has no signature-based transfer, so you send two transactions on QIE, an approval for exactly the amount and the lock, and pay their QIE gas (a fraction of a cent). The filler delivers USDC on Base, with ETH for gas if you want it.

**Which source chains?**
Base and Ethereum are live on mainnet, each proven with real funds (Transparency). The filler, SDK, CLI and app also serve Arbitrum and OP Mainnet, plus their Sepolia testnets. Each needs only its escrow deployed (`scripts/deploy/deploy-source.sh`), and the app lists a chain as live the moment its deployment is recorded. Every source chain uses Circle's native USDC and the same contract, with the same Stage 1 caps.
