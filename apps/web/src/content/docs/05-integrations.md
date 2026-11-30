# Integrations

Most QIE applications need nothing on chain to accept USDC from Base, Ethereum, Arbitrum or OP Mainnet:
- **Arrive** delivers QUSDC and QIE for gas to any address, and the app takes it from there.
- **Pay** delivers QUSDC to the address a QIE ID points to.

The front end is the [widget](/docs/widget), in plain HTML, React, Next.js, Vue or Angular.

An **adapter** is only for **Actions**, where one signature on Base should also complete a call in your contract. It is a small stateless contract the executor calls with QUSDC.

```solidity
interface IActionAdapter {
    /// Pull up to `amount` QUSDC from the executor (it approved exactly `amount`) and act on it.
    function execute(bytes32 intentId, uint256 amount, bytes calldata data) external;

    /// What `execute` would do, without the secret: whether it succeeds and how much it would take.
    function preview(uint256 amount, bytes calldata data) external view returns (bool ok, uint256 spend);
}
```

The executor's rules make an adapter safe to write:

- It approves exactly `amountOut`, calls the adapter with a fixed gas limit the depositor signed, and revokes the allowance afterwards.
- Whatever the adapter does not take goes to the depositor's fallback address.
- A reverting adapter never strands funds: the whole amount is delivered to the depositor ("execute or deliver").
- The depositor signs the hash of the call data, so a relayer or filler cannot change it.
- Adapters are fixed when the executor is deployed. There is no admin who can add one later.

## Imole: solar installments

`ImoleAdapter` pays toward an active Imole pay-as-you-go plan. Its call data is `abi.encode(uint256 planId)`. It takes `min(amount, what the plan still owes)` and calls `imole.pay(planId, spend)`; any remainder is delivered back to the payer.

Verified against the live Imole contract on a QIE mainnet fork (validation B4): paying a live plan with the residual returned, a partial installment, and a missing plan delivering to the fallback.

## Adding your application

1. Write an adapter against `IActionAdapter`, keeping it stateless and permissionless.
2. Test it against your live contracts on a QIE fork; `contracts/evm/test/fork/qie` shows how.
3. Landfall's executor fixes its adapter set at deployment, so a new adapter ships with the next executor version. Existing intents are unaffected.
4. Add the widget to your page with `kind="action"` and your adapter's fields.

On mainnet today: Imole's pay-as-you-go solar plans, through `ImoleAdapter`. An integration appears in the app only once its adapter is deployed and verified.

## Examples

| Example | Uses | What it shows |
|---|---|---|
| `examples/basic-checkout` | Pay, plain HTML | A shop page that marks an order paid only when its own QUSDC balance on QIE rises |
| `examples/imole-integration` | Action (`ImoleAdapter`), Vue with `@uselandfall/widget` and `@uselandfall/sdk` | Topping up Imole's public demo solar kit from any of the four chains, with a live itemized price, read back from `kitStatus` on QIE |
| `examples/sureword` ([live](https://sureword-neon.vercel.app)) | Arrive, React with `@uselandfall/widget` | A complete application: backed commercial promises on QIE, with reserves funded from Base. It uses the widget like any outside developer, with its own lockfile and no access to Landfall's internals. Its recorded runs on testnet and mainnet are in `examples/sureword/docs/results` |

Each example is labelled with what it is: a reference integration, not a partnership. Imole's demo kit is the one its README opens to public payments.
