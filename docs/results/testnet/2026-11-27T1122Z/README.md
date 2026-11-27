# Testnet campaign 2026-11-27T1122Z

**Label: testnet.** Testnet sandbox (Base Sepolia → QIE testnet, test tokens). Test tokens only: Circle's test USDC on Base Sepolia, and Landfall's testnet-only tQUSDC, test QIE ID registries and test applications on QIE testnet. These results say nothing about QUSDC, QIE ID or Imole on mainnet, which are covered by the fork suites and the mainnet runs.

The depositor (tester `0x95a1…907D`) holds no ETH on Base Sepolia: every intent is one signature.

| Scenario | Result | Observed | Signed → settled (s) | Secret only in own claim | Base lock | QIE fill | QIE settlement | Base redemption |
|---|---|---|---|---|---|---|---|---|
| arrive | PASS | settled:executed | 17.7 | yes | [0x11e265a4…](https://base-sepolia.blockscout.com/tx/0x11e265a4aadbaf98b843779fa51728edc9a18ae993429f7324c3abf7f0a43ecd) | [0x3e47da07…](https://testnet.qie.digital/tx/0x3e47da07e8585d9307c77bbfde56a2b9ceb2d0d4a6b56d7b09934a94c18b6707) | – | – |
| pay-free-name | PASS | settled:executed | 15.6 | yes | [0x17c2f689…](https://base-sepolia.blockscout.com/tx/0x17c2f6896bace5c7105bf94fff1b84a49403c2c7689bd3c9c888ccb538b3b2ef) | [0x67f2d18b…](https://testnet.qie.digital/tx/0x67f2d18b8f0c12a9fba37bff05344348b238a42fcf1f433f341f5c5262e8fdea) | – | – |
| pay-paid-name | PASS | settled:executed | 18.5 | yes | [0x6003d9e6…](https://base-sepolia.blockscout.com/tx/0x6003d9e6bada9ce87582a7baac30c24d1117235db24cf392f7446bb815315088) | [0x88490e34…](https://testnet.qie.digital/tx/0x88490e34f591504e0c8b6c25cb024b69af9d7219a4bc2bedc8d652b8b0999319) | [0xa150ddd7…](https://testnet.qie.digital/tx/0xa150ddd73f932c295b71c2837ac48ffeeb6c4198e72bc69f50cb9449fe3d8115) | – |
| action-merchant | PASS | settled:executed | 13.5 | yes | [0xf84f9018…](https://base-sepolia.blockscout.com/tx/0xf84f9018df61a1fa713a6a946f41e36b5217625b0d648da44de72bf04dd30505) | [0x5249c289…](https://testnet.qie.digital/tx/0x5249c28926f2aa454e1c453db3289b6f5703678c6f639b65ccd3b9d2412a1cfa) | [0x74528e38…](https://testnet.qie.digital/tx/0x74528e384a2f2c5cfa50fd1101dd65691d5d1b93111e5b81999920de44d20724) | [0xc3e8c22d…](https://base-sepolia.blockscout.com/tx/0xc3e8c22d619813d7fb08c48e7af263a0f976cc58fb500eca5b06502ba8c63ca0) |
| action-fails-delivers | PASS | settled:actionFailed | 12.4 | yes | [0xf98846a9…](https://base-sepolia.blockscout.com/tx/0xf98846a9c666707226756aa150b6e1b92a7d864dc7e826944d1c1c337cbc43ca) | [0xc46a1c71…](https://testnet.qie.digital/tx/0xc46a1c7128920b8e69c9a1b8e52e0f140987886f079c836bc72c3ca595c25bbd) | [0xa09b20a7…](https://testnet.qie.digital/tx/0xa09b20a77b2dacad23731f88f7cec76022285168cfac30cbe6fbf1e418961b94) | [0x32fd6dd7…](https://base-sepolia.blockscout.com/tx/0x32fd6dd7e89e1c3b0433e049a343f1a03b7ecbc3dd4ad3edd855792868fad04c) |
| browser-restart | PASS | settled:executed | 9.2 | yes | [0xb8a05963…](https://base-sepolia.blockscout.com/tx/0xb8a05963564e0f7e2bfa5a59c666bead339fcb5fa805a0732ba9e190256dc7f8) | [0xe4fbccba…](https://testnet.qie.digital/tx/0xe4fbccba29ab60152f04c672f21da7d36dd3cd0f584f77b0a81666399c4454c6) | – | – |
| device-change | PASS | settled:executed | 20.3 | yes | [0xb2b07a11…](https://base-sepolia.blockscout.com/tx/0xb2b07a11742f2a6f3c15155973041fa86f650f5ed2be792476bfb032627636f8) | [0x14dab7b4…](https://testnet.qie.digital/tx/0x14dab7b46c049ae68731341fe0cd7f71f0745bc7a058a3a6fe4b501bb3e50495) | – | – |
| endpoint-down | PASS | settled:executed | 16 | yes | [0x0213c9a4…](https://base-sepolia.blockscout.com/tx/0x0213c9a44af99e3fc2a8223de8047043336cb21525c835e198eb2d836167ef0f) | [0xc74a245c…](https://testnet.qie.digital/tx/0xc74a245ce6cac71c7f37ee72b4ee844442c14bdd0eaaa1adcc11f1c05e82b2b4) | – | – |
| declined-preview | PASS | refunded:- | – | yes | [0x702872b9…](https://base-sepolia.blockscout.com/tx/0x702872b991c471ac82af5d2a3d5cfa4d59865552074596b135af4cca024c7f67) | [0x56b1aa6d…](https://testnet.qie.digital/tx/0x56b1aa6db9769deb0dfa20ae5490e6c9f5c7b1752f71e91ac413bf02818a7ce3) | – | – |
| no-fill-refund | PASS | refunded:- | – | yes | – | – | – | – |

- **arrive:** Arrive: USDC on Base Sepolia becomes tQUSDC plus QIE gas, one signature, no ETH. Expected `settled:executed`, observed `settled:executed`.
- **pay-free-name:** Pay a QIE ID held by the free-ID registry (bola.qie). Expected `settled:executed`, observed `settled:executed`.
- **pay-paid-name:** Pay a QIE ID held by the paid-ID registry (ada.qie). Expected `settled:executed`, observed `settled:executed`.
- **action-merchant:** Complete an application action (pay a merchant invoice). Expected `settled:executed`, observed `settled:executed`.
- **action-fails-delivers:** The application refuses after reveal: execute or deliver sends tQUSDC to the fallback. Expected `settled:actionFailed`, observed `settled:actionFailed`.
- **browser-restart:** Sign, close the client, reopen from saved storage, finish. Expected `settled:executed`, observed `settled:executed`.
- **device-change:** Export the recovery file, import it into a fresh device store, finish there. Expected `settled:executed`, observed `settled:executed`.
- **endpoint-down:** With one QIE endpoint unreachable the client waits and reveals nothing; it settles once both answer. Expected `settled:executed`, observed `settled:executed`.
- **declined-preview:** Preview shows the action would fail; the depositor never reveals; both legs unwind and the keeper refunds the lock. Expected `refunded:-`, observed `refunded:-`.
- **no-fill-refund:** No filler ever fills: the depositor never reveals, and anyone refunds the lock after expiry (here: the CLI's refund, paid by the operator). Expected `refunded:-`, observed `refunded:-`.

Relayer: https://landfall-filler-testnet.truly-learning-app.workers.dev

Reproduce: start the filler (`NETWORK=testnet pnpm --filter @landfall/filler start`) and run `pnpm --filter @landfall/cli landfall campaign --network testnet`.
