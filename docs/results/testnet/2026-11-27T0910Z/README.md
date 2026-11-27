# Testnet campaign 2026-11-27T0910Z (interrupted)

**Label: testnet.** Amount per intent: 0.25 USDC.

This run was interrupted. The session running the campaign process ended during the wait for the two unwinding scenarios, so `campaign.json` was never written. Below is the console output exactly as recorded. The unwinding intents were finished afterwards by the service's keeper (declined preview) and by permissionless refunds with `landfall refund` (no fill); see the service log.

```
Landfall testnet campaign 2026-11-27T0910Z
Testnet sandbox (Base Sepolia → QIE testnet, test tokens)
• arrive … PASS (settled:executed, 17.2s)
• pay-free-name … PASS (settled:executed, 14.1s)
• pay-paid-name … PASS (settled:executed, 15.4s)
• action-merchant … PASS (settled:executed, 17.3s)
• action-fails-delivers … PASS (settled:actionFailed, 17s)
• browser-restart … PASS (settled:executed, 32.6s)
• device-change … PASS (settled:executed, 22.4s)
• endpoint-down … PASS (settled:executed, 23.2s)
• declined-preview … • no-fill-refund … 
waiting for the two unwinding scenarios (real expiry windows, about 31 minutes)…
```
