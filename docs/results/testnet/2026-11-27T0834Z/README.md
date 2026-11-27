# Testnet campaign 2026-11-27T0834Z

**Label: testnet.** Testnet sandbox (Base Sepolia → QIE testnet, test tokens). Test tokens only: Circle's test USDC on Base Sepolia, and Landfall's testnet-only tQUSDC, test QIE ID registries and test applications on QIE testnet. These results say nothing about QUSDC, QIE ID or Imole on mainnet, which are covered by the fork suites and the mainnet runs.

The depositor (tester `0x95a1…907D`) holds no ETH on Base Sepolia: every intent is one signature.

| Scenario | Result | Observed | Signed → settled (s) | Secret only in own claim | Base lock | QIE fill | QIE settlement | Base redemption |
|---|---|---|---|---|---|---|---|---|
| arrive | PASS | settled:executed | 19 | yes | [0x6c1873cd…](https://base-sepolia.blockscout.com/tx/0x6c1873cd669dd24659bd591c8164687d1380fde096169cf4ac8f9156f46d817f) | [0xbed5d583…](https://testnet.qie.digital/tx/0xbed5d583a47cb08898d0960945f2efeb3cfe52a437fd2b423f527796089393fe) | – | – |
| pay-free-name | PASS | settled:executed | 21 | yes | [0xde07ec2e…](https://base-sepolia.blockscout.com/tx/0xde07ec2ee2f91ee09ed1b8a23b2a097fded5868380561623a64d88218fae9f4b) | [0x32ba9f1a…](https://testnet.qie.digital/tx/0x32ba9f1aff39478c190f56126b04e055a5696ef313bd05d981e415f5590c8e4b) | – | – |
| pay-paid-name | PASS | settled:executed | 14.1 | yes | [0xa7f283b9…](https://base-sepolia.blockscout.com/tx/0xa7f283b97c8747a2739034f1cf7642e2e08e216c1b4490228f8d4b5ed23241d1) | [0xf83aa53d…](https://testnet.qie.digital/tx/0xf83aa53d40c6243864715c6775fb8703dd7077b651a686a7e93c8dcacef43534) | – | – |
| action-merchant | PASS | settled:executed | 17.1 | yes | [0xa2aa6e3c…](https://base-sepolia.blockscout.com/tx/0xa2aa6e3c0797684efb7e5b744b79aa29138387e8331c99374b9535618f0c3fdb) | [0xf98d51b0…](https://testnet.qie.digital/tx/0xf98d51b06a9431b2f813398972accf0b7e22c0fe329ce853c865babf8c207bf7) | – | – |
| action-fails-delivers | PASS | settled:actionFailed | 16.4 | yes | [0xcabd6427…](https://base-sepolia.blockscout.com/tx/0xcabd64279c365efc8e7d8211d79d77c017e9516326b9480c1865b1acde9bee76) | [0x989152d9…](https://testnet.qie.digital/tx/0x989152d97dc783435cd8ec089f271c310a997dc01a64fb1979e9f2094265e7b8) | – | – |
| browser-restart | PASS | settled:executed | 15.4 | yes | [0xd975d95e…](https://base-sepolia.blockscout.com/tx/0xd975d95e6066cadea0bf1637dbaacaf052b445e4e03bd181d7c1600563509a20) | [0xa904b4dd…](https://testnet.qie.digital/tx/0xa904b4ddce8077b08d99840786980f274dba5ab3d03f4a0ead15312beac9eecd) | – | – |
| device-change | PASS | settled:executed | 15.5 | yes | [0xfc446ed0…](https://base-sepolia.blockscout.com/tx/0xfc446ed02d0849c063000488b7fa2f126482803402bd20178d3541fc6224aed5) | [0x76fdb0dc…](https://testnet.qie.digital/tx/0x76fdb0dcd564f60a404babb51b713285a1b187d29f628fda06e11b050cecb826) | – | – |
| endpoint-down | PASS | settled:executed | 17.9 | yes | [0x393f7c1d…](https://base-sepolia.blockscout.com/tx/0x393f7c1db92c9fcae9c79db11df1470f9a7bfef40ca82d9964708007d59369b8) | [0x0a765ab5…](https://testnet.qie.digital/tx/0x0a765ab54c97487bc5fceae3560b7db410f5846b3752f5b3614c25f3bcb50808) | [0xbf8ea804…](https://testnet.qie.digital/tx/0xbf8ea804591e47a0cc729ac8f5a19a809e8bf83c4a482a66281fdbde1ac7f214) | – |
| declined-preview | PASS | refunded:- | – | yes | [0xa5f65395…](https://base-sepolia.blockscout.com/tx/0xa5f65395e67f172d6502b63f4333fc63afae43cacb5b7858d040beedc4f00d66) | [0x3691badc…](https://testnet.qie.digital/tx/0x3691badccf82a8274a8d132c4183c283a3531c60c10099d55f507d7df7ff1ab0) | – | – |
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

Reproduce: start the filler (`NETWORK=testnet pnpm --filter @landfall/filler start`) and run `pnpm --filter @landfall/cli landfall campaign --network testnet`.
