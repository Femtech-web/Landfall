# Testnet campaign 2026-11-27T0912Z (interrupted)

**Label: testnet.** Amount per intent: 0.25 USDC.

This run was interrupted. The session running the campaign process ended during the wait for the two unwinding scenarios, so `campaign.json` was never written. Below is the console output exactly as recorded. The unwinding intents were finished afterwards by the service's keeper (declined preview) and by permissionless refunds with `landfall refund` (no fill); see the service log.

```
Landfall testnet campaign 2026-11-27T0912Z
Testnet sandbox (Base Sepolia → QIE testnet, test tokens)
• arrive … FAIL (halt)
• pay-free-name … PASS (settled:executed, 24.7s)
• pay-paid-name … PASS (settled:executed, 29.4s)
• action-merchant … PASS (settled:executed, 25s)
• action-fails-delivers … PASS (settled:actionFailed, 39.2s)
• browser-restart … PASS (settled:executed, 20.6s)
• device-change … PASS (settled:executed, 32.6s)
• endpoint-down … PASS (settled:executed, 30.9s)
• declined-preview … • no-fill-refund … 
waiting for the two unwinding scenarios (real expiry windows, about 31 minutes)…
```

**The `arrive` halt.** This run started before the fix that tolerates endpoint lag. The intent's first fill ran out of gas: QIE's `eth_estimateGas` leaves only about 2% headroom. The filler retried, and the retried fill landed on one QIE endpoint a block before the other. The client then treated the disagreement as a conflict and halted. No secret was revealed. The intent unwound: the keeper refunded the fill on QIE and then the lock on Base.

Both causes are fixed:
- The filler now adds 30% headroom to QIE gas estimates. A service test emulates the tight estimates.
- The SDK reads the endpoints as their least advanced view: lag means wait, and only a conflicting fill means halt. SDK tests cover the lagging endpoint and a fill with wrong terms.
