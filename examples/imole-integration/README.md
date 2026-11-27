# Imole integration

A static page that pays toward [Imole](https://mainnet.qie.digital/address/0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD)'s public demo solar kit on QIE, from USDC on Base, through Landfall's widget. Open `index.html` in a browser; it needs no build.

**What it uses**
- **Landfall's widget**, from the public script, in Action mode: `adapter="ImoleAdapter" plan-id="2"`.
- **Two calls to QIE's public RPC.** After the widget reports `landed`, the page reads `kitStatus(2)` again. It shows the chain's answer, never the widget's.

**What happens on chain**
- The payer signs one EIP-3009 authorization on Base.
- Landfall's executor calls `ImoleAdapter.execute`. That pays `ImolePAYG.pay(2, amount)`, capped at what the plan still owes.
- If the plan cannot take the payment, the QUSDC goes to the payer's own address on QIE instead ("execute or deliver").

**Recorded on mainnet** (`docs/results/mainnet/2026-11-27-stage1.md`):
- **Scenario 3:** 0.2 USDC from Base paid 0.191518 QUSDC into plan 2, settling in 25.5 s. It turned the kit on for about 40 minutes and left the plan 35% paid.
- **Scenario 4:** the same action against a plan that does not exist delivered the QUSDC to the payer, and no call reached Imole.

**Terms of use**
- Plan 2 is the demo kit that Imole's README invites the public to pay into.
- Do not pay off plans, and do not interfere with Imole's state beyond that use.
- Landfall and Imole are independent projects. This example is not a partnership.
