# Testnet campaign 2026-11-27T0949Z (Cloudflare-hosted service)

**Label: testnet.** Relayer: `https://landfall-filler-testnet.truly-learning-app.workers.dev`, the service running as a Cloudflare Durable Object. Amount per intent: 0.5 USDC.

All eight fast scenarios passed. One unwinding scenario printed PASS. Then the campaign process exited with code 0 before printing the second one or writing `campaign.json`. Node exits quietly when its event loop drains under an unresolved promise. The campaign now saves its record after every scenario and names anything still pending at exit.

**What the chain says:** all ten of this run's locks resolved as designed. Read back by depositor address with `landfall locks`:

```
0xd70a5832f0806f2f794ea05e5ed945380ed9863451b62b8b306d5b28ade2635b  claimed   0.5 USDC  expiry 2026-11-27T10:20:47.000Z
0xcf57abeedb5b5c2dd5bc4a210f23559ad0b02493d0e901c24e43604e5a575946  claimed   0.5 USDC  expiry 2026-11-27T10:21:09.000Z
0x59a633f0cea40421238fc1dc64201943b147646bf9d0ebbb1ca0d4cc163a023a  claimed   0.5 USDC  expiry 2026-11-27T10:21:31.000Z
0x7a1bea196426c6c4376b45cc1e24889d80a911306dc8a124316b8b5f18edae0f  claimed   0.5 USDC  expiry 2026-11-27T10:21:51.000Z
0x58fcf958540acf55c395fe070afee1950c28d7591b1e63a3ab3936b81e9dc5a9  claimed   0.5 USDC  expiry 2026-11-27T10:22:22.000Z
0xd484fabe9e5daf3511227e68d75fd8efd245dcc7233efda21ddc89c3441178b4  claimed   0.5 USDC  expiry 2026-11-27T10:23:19.000Z
0xaa5eea8edc5156a09fe99b6a92b8a950537b427faf4d4261dcd77958632418e9  claimed   0.5 USDC  expiry 2026-11-27T10:23:50.000Z
0x38a61190befffa08b79286f6a96f0535f99b468fadc60d5878a05e8ec1cdf823  claimed   0.5 USDC  expiry 2026-11-27T10:24:05.000Z
0x6013f90009f6b9cf4be6935c7e7588020c81864a8d2f78591317f4d0636378ad  refunded  0.5 USDC  expiry 2026-11-27T10:24:23.000Z
0x377e136217a8720f8c961e787080d40cd229798ce511cf7560d2f187a07402ef  refunded  0.5 USDC  expiry 2026-11-27T10:24:36.000Z
```

- Eight locks are `claimed`: the Cloudflare-hosted filler redeemed them after each depositor's claim settled on QIE.
- Two are `refunded`. The declined preview was refunded by the hosted keeper. The no-fill lock was refunded by a third party, the operator account running the campaign.

Console output:

```
Landfall testnet campaign 2026-11-27T0949Z
Testnet sandbox (Base Sepolia → QIE testnet, test tokens)
• arrive … PASS (settled:executed, 16.9s)
• pay-free-name … PASS (settled:executed, 19.2s)
• pay-paid-name … PASS (settled:executed, 17.8s)
• action-merchant … PASS (settled:executed, 27.2s)
• action-fails-delivers … PASS (settled:actionFailed, 52.7s)
• browser-restart … PASS (settled:executed, 24.4s)
• device-change … PASS (settled:executed, 13.2s)
• endpoint-down … PASS (settled:executed, 16s)
• declined-preview … • no-fill-refund … 
waiting for the two unwinding scenarios (real expiry windows, about 31 minutes)…
PASS (refunded:-)
```
