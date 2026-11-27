# Widget

The widget puts Landfall inside any page: wallet connection, the review, the signature, live tracking and the recovery kit. It is an iframe of this app's `/embed` route, so your page never handles the secret or the claim key.

## Drop-in element

```html
<script src="https://landfall-nu.vercel.app/widget/v1.js" defer></script>

<landfall-pay
  network="testnet"
  kind="action"
  adapter="TestMerchantAdapter"
  invoice="INV-0042"
  amount="5">
</landfall-pay>
```

| Attribute | Values |
|---|---|
| `network` | `testnet` or `mainnet` |
| `kind` | `arrive`, `pay` or `action` |
| `amount` | USDC amount to prefill |
| `to` | Arrive: the recipient on QIE |
| `name` | Pay: the QIE ID |
| `adapter` | Action: the adapter name (`ImoleAdapter` on mainnet) |
| `plan-id`, `invoice` | Action: the adapter's fields |
| `lock` | Present to hide the Arrive / Pay / Actions switch |
| `gas` | `yes` or `no`: deliver QIE for gas, paid for in the fee (default: yes for Arrive, no otherwise) |

A live example of a merchant page using it: [landfall-nu.vercel.app/widget/demo.html](https://landfall-nu.vercel.app/widget/demo.html).

## Events

The element fires DOM events as the intent moves:

```js
document.querySelector("landfall-pay").addEventListener("landfall:status", (e) => {
  // e.detail = { id, phase: "underway" | "landed" | "unwinding" | "refunded" | "expired" | "halted", outcome }
});
```

Events are informational only. Treat a payment as complete when your own contract or indexer observes it on QIE; for an Action, that is your adapter's event.

## Iframe only

```html
<iframe src="https://landfall-nu.vercel.app/embed?network=testnet&kind=pay&name=bola.qie&amount=1"
        style="width:100%;max-width:480px;height:720px;border:0" allow="clipboard-write"></iframe>
```
