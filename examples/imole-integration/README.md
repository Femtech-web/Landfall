# Imole integration

A Vue app that pays toward [Imole](https://mainnet.qie.digital/address/0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD)'s public demo solar kit on QIE, from USDC on Base, Ethereum, Arbitrum or OP Mainnet. It uses Landfall's two npm packages exactly as an outside developer would, from its own `package.json` and lockfile outside Landfall's workspace.

```bash
pnpm install --ignore-workspace
pnpm dev        # http://localhost:5181
```

**What it uses**
- **`@uselandfall/widget/vue`** for the payment, in Action mode: `<LandfallPay kind="action" adapter="ImoleAdapter" :plan-id="2" :source="source" />`. Its `status` events feed the page's log.
- **`@uselandfall/sdk`** for everything else Landfall-specific: the ImoleAdapter address (`DEPLOYMENTS`), Imole's contract and QIE's RPC endpoints (`QIE`), and a live, itemized price for the chosen chain (`hostedConfig` and `HttpRelayer.quote`) before any wallet connects. The widget asks for its own quote at review, and that is the one the payer signs.
- **QIE's public RPC, read directly.** After the widget reports `landed`, the page reads `kitStatus(2)` again (`src/imole.ts`). It shows the chain's answer, never the widget's.

The no-build version of a Landfall integration is [`examples/basic-checkout`](../basic-checkout/README.md): one script tag in plain HTML.

**What happens on chain**
- The payer signs one EIP-3009 authorization on Base.
- Landfall's executor calls `ImoleAdapter.execute`. That pays `ImolePAYG.pay(2, amount)`, capped at what the plan still owes.
- If the plan cannot take the payment, the QUSDC goes to the payer's own address on QIE instead ("execute or deliver").

**Recorded on mainnet** (`docs/results/mainnet/2026-11-27-stage1.md`):
- **Scenario 3:** 0.2 USDC from Base paid 0.191518 QUSDC into plan 2, settling in 25.5 s. It turned the kit on for about 40 minutes and left the plan 35% paid.
- **Scenario 4:** the same action against a plan that does not exist delivered the QUSDC to the payer, and no call reached Imole.

Those runs went through Landfall's own app. This Vue version was checked on 2026-11-30 up to the signature: the kit read from QIE, live mainnet prices from all four chains, and the widget mounted for each. It added no new payment.

**Terms of use**
- Plan 2 is the demo kit that Imole's README invites the public to pay into.
- Do not pay off plans, and do not interfere with Imole's state beyond that use.
- Landfall and Imole are independent projects. This example is not a partnership.
