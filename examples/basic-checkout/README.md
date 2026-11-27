# Basic checkout

The smallest useful Landfall integration: a shop page takes a payment to its QIE ID from a buyer who holds USDC on Base. It is one static `index.html`, with no build and no backend.

**What it uses**
- **The widget in Pay mode:** `<landfall-pay network="testnet" kind="pay" name="bola.qie" amount="1" lock>`.
- **One call to QIE's public RPC:** the shop's QUSDC balance, read before and after.

**Why the balance and not the event.** The widget's `landfall:status` events report progress. They are not proof of payment. The shop knows its own address, so it marks the order paid only when its balance on QIE rises.
- If the QIE ID stopped pointing to the shop before settlement, Landfall delivers to the buyer's own address instead. The shop's balance does not move, and the page says so.

**Defaults:** the testnet sandbox, where `bola.qie` resolves to a test address. On mainnet, set `network="mainnet"`, a QIE ID the shop owns, the address it resolves to, `https://rpc1mainnet.qie.digital`, and QUSDC `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5`.

**Run it.** Serve the folder (`npx serve examples/basic-checkout`) or open `index.html` directly.
