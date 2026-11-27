# Testnet campaign 2026-11-27T0823Z

**Label: testnet.** Testnet sandbox (Base Sepolia → QIE testnet, test tokens). Test tokens only: Circle's test USDC on Base Sepolia, and Landfall's testnet-only tQUSDC, test QIE ID registries and test applications on QIE testnet. These results say nothing about QUSDC, QIE ID or Imole on mainnet, which are covered by the fork suites and the mainnet runs.

The depositor (tester `0x95a1…907D`) holds no ETH on Base Sepolia: every intent is one signature.

| Scenario | Result | Observed | Signed → settled (s) | Secret only in own claim | Base lock | QIE fill | QIE settlement | Base redemption |
|---|---|---|---|---|---|---|---|---|
| arrive | PASS | settled:executed | 13.6 | yes | [0xc412868b…](https://base-sepolia.blockscout.com/tx/0xc412868b9e06120f0f0d0fdde46e0e6080090618e51fd5939761d329e2d7edc9) | [0x92a04c81…](https://testnet.qie.digital/tx/0x92a04c8157fae227bafcf7cac22421c6926dbe9e83366cd2fe85ce4ca3858083) | – | – |
| pay-free-name | PASS | settled:executed | 14 | yes | [0x5c1d4c74…](https://base-sepolia.blockscout.com/tx/0x5c1d4c743c1523545df3164a659915a4590dd06b3a14d32b83d67a7677befabf) | [0xfb3b9b5f…](https://testnet.qie.digital/tx/0xfb3b9b5f8b6298bd23cd22644e0ef004f22dff54abb3ad541ba822b3f3e74e94) | – | – |
| pay-paid-name | FAIL | error: ada.qie is not a QIE ID | – | yes | – | – | – | – |
| action-merchant | FAIL | error: The request took too long to respond.

URL: https://sepolia.base.org/
Request body: {"method":"eth_call","params":[{"data":"0x3644e515","to":"0x036CbD53842c5426634e7929541eC2318f3dCF7e"},"latest"]}
 
Raw Call Arguments:
  to:    0x036CbD53842c5426634e7929541eC2318f3dCF7e
  data:  0x3644e515
 
Contract Call:
  address:   0x036CbD53842c5426634e7929541eC2318f3dCF7e
  function:  DOMAIN_SEPARATOR()

Docs: https://viem.sh/docs/contract/readContract
Details: The request timed out.
Version: viem@2.58.7 | – | yes | – | – | – | – |
| action-fails-delivers | FAIL | error: The request took too long to respond.

URL: https://sepolia.base.org/
Request body: {"method":"eth_call","params":[{"data":"0x3644e515","to":"0x036CbD53842c5426634e7929541eC2318f3dCF7e"},"latest"]}
 
Raw Call Arguments:
  to:    0x036CbD53842c5426634e7929541eC2318f3dCF7e
  data:  0x3644e515
 
Contract Call:
  address:   0x036CbD53842c5426634e7929541eC2318f3dCF7e
  function:  DOMAIN_SEPARATOR()

Docs: https://viem.sh/docs/contract/readContract
Details: The request timed out.
Version: viem@2.58.7 | – | yes | – | – | – | – |
| browser-restart | FAIL | error: HTTP request failed.

URL: https://sepolia.base.org/
Request body: {"method":"eth_call","params":[{"data":"0x3644e515","to":"0x036CbD53842c5426634e7929541eC2318f3dCF7e"},"latest"]}
 
Raw Call Arguments:
  to:    0x036CbD53842c5426634e7929541eC2318f3dCF7e
  data:  0x3644e515
 
Contract Call:
  address:   0x036CbD53842c5426634e7929541eC2318f3dCF7e
  function:  DOMAIN_SEPARATOR()

Docs: https://viem.sh/docs/contract/readContract
Details: fetch failed
Version: viem@2.58.7 | – | yes | – | – | – | – |
| device-change | PASS | settled:executed | 32.5 | yes | [0xba76f0d3…](https://base-sepolia.blockscout.com/tx/0xba76f0d321889da44259eb4c87af219c29cb253cf83939003a85b53389e64d05) | [0x202f15e5…](https://testnet.qie.digital/tx/0x202f15e52b746e942962964f87e61e1a2004e33b8a81807cc98c77b9b8ada27b) | – | – |
| endpoint-down | PASS | settled:executed | 20.5 | yes | [0x145aea70…](https://base-sepolia.blockscout.com/tx/0x145aea7028a46a316df25ea0c82728a71f7758f3beb744a1087de825128dad4e) | [0x7cb2af3e…](https://testnet.qie.digital/tx/0x7cb2af3eea1e427b0383b65fb3c7d96b104ee5bd52a036ed8bccc34a501dfc22) | [0x3be3f5d7…](https://testnet.qie.digital/tx/0x3be3f5d7bb54d4978fc59cc23f44bcf782fb37a1b9102febcd5fba89236672a7) | – |
| declined-preview | PASS | refunded:- | – | yes | [0x8c3238f3…](https://base-sepolia.blockscout.com/tx/0x8c3238f32f06d609f0a9c17077c22c1d940c1d7aefdb42b6e2a352bc00e0c097) | [0x62b08bc1…](https://testnet.qie.digital/tx/0x62b08bc146e68d7ccdf3fa03b42089dbe42631b3ef5b4c31d934df3a68c5329b) | – | – |
| no-fill-refund | PASS | refunded:- | – | yes | – | – | – | – |

- **arrive:** Arrive: USDC on Base Sepolia becomes tQUSDC plus QIE gas, one signature, no ETH. Expected `settled:executed`, observed `settled:executed`.
- **pay-free-name:** Pay a QIE ID held by the free-ID registry (bola.qie). Expected `settled:executed`, observed `settled:executed`.
- **pay-paid-name:** Pay a QIE ID held by the paid-ID registry (ada.qie). Expected `settled:executed`, observed `error: ada.qie is not a QIE ID`.
- **action-merchant:** Complete an application action (pay a merchant invoice). Expected `settled:executed`, observed `error: The request took too long to respond.

URL: https://sepolia.base.org/
Request body: {"method":"eth_call","params":[{"data":"0x3644e515","to":"0x036CbD53842c5426634e7929541eC2318f3dCF7e"},"latest"]}
 
Raw Call Arguments:
  to:    0x036CbD53842c5426634e7929541eC2318f3dCF7e
  data:  0x3644e515
 
Contract Call:
  address:   0x036CbD53842c5426634e7929541eC2318f3dCF7e
  function:  DOMAIN_SEPARATOR()

Docs: https://viem.sh/docs/contract/readContract
Details: The request timed out.
Version: viem@2.58.7`.
- **action-fails-delivers:** The application refuses after reveal: execute or deliver sends tQUSDC to the fallback. Expected `settled:actionFailed`, observed `error: The request took too long to respond.

URL: https://sepolia.base.org/
Request body: {"method":"eth_call","params":[{"data":"0x3644e515","to":"0x036CbD53842c5426634e7929541eC2318f3dCF7e"},"latest"]}
 
Raw Call Arguments:
  to:    0x036CbD53842c5426634e7929541eC2318f3dCF7e
  data:  0x3644e515
 
Contract Call:
  address:   0x036CbD53842c5426634e7929541eC2318f3dCF7e
  function:  DOMAIN_SEPARATOR()

Docs: https://viem.sh/docs/contract/readContract
Details: The request timed out.
Version: viem@2.58.7`.
- **browser-restart:** Sign, close the client, reopen from saved storage, finish. Expected `settled:executed`, observed `error: HTTP request failed.

URL: https://sepolia.base.org/
Request body: {"method":"eth_call","params":[{"data":"0x3644e515","to":"0x036CbD53842c5426634e7929541eC2318f3dCF7e"},"latest"]}
 
Raw Call Arguments:
  to:    0x036CbD53842c5426634e7929541eC2318f3dCF7e
  data:  0x3644e515
 
Contract Call:
  address:   0x036CbD53842c5426634e7929541eC2318f3dCF7e
  function:  DOMAIN_SEPARATOR()

Docs: https://viem.sh/docs/contract/readContract
Details: fetch failed
Version: viem@2.58.7`.
- **device-change:** Export the recovery file, import it into a fresh device store, finish there. Expected `settled:executed`, observed `settled:executed`.
- **endpoint-down:** With one QIE endpoint unreachable the client waits and reveals nothing; it settles once both answer. Expected `settled:executed`, observed `settled:executed`.
- **declined-preview:** Preview shows the action would fail; the depositor never reveals; both legs unwind and the keeper refunds the lock. Expected `refunded:-`, observed `refunded:-`.
- **no-fill-refund:** No filler ever fills: the depositor never reveals, and anyone refunds the lock after expiry (here: the CLI's refund, paid by the operator). Expected `refunded:-`, observed `refunded:-`.

Reproduce: start the filler (`NETWORK=testnet pnpm --filter @landfall/filler start`) and run `pnpm --filter @landfall/cli landfall campaign --network testnet`.
