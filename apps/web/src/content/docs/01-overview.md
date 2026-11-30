# Landfall

Landfall takes USDC on another chain (Base, Ethereum, Arbitrum or OP Mainnet) and finishes something with it on QIE, from a single signature. You don't use a bridge interface, you don't need ETH, and you don't need to buy QIE before your first transaction.

It does three things:

| | What arrives on QIE | Typical use |
|---|---|---|
| **Arrive** | QUSDC and a small amount of QIE for gas, at your address | Your first minute on QIE starts with a usable balance |
| **Pay** | QUSDC at the address a QIE ID resolves to | Pay a person or merchant by name |
| **Actions** | A call into a QIE application, paid in QUSDC | Pay an Imole solar installment directly from Base |

The same protocol also runs the other way: QUSDC on QIE out to USDC on Base, with ETH for gas if you want it ([Leaving QIE](/docs/how-it-works)).

## How it works, in one paragraph

You sign an EIP-3009 authorization for USDC on Base (or Ethereum, Arbitrum or OP; Base stands for all four here). The authorization's nonce is the intent's id, so the signature covers every field of the intent. A relayer locks the USDC in an escrow that has no owner, under a hashlock whose secret exists only in your browser. A filler delivers on QIE first: the output, gas for you, and gas for a one-time claim key. Your browser checks the fill on every QIE endpoint, then reveals the secret inside its own claim transaction. That transaction settles your intent and pays the filler's way back: the filler uses the now-public secret to collect your USDC on Base. If anything goes wrong before the reveal, the USDC is refunded on Base. After the reveal, settlement on QIE either executes your intent or delivers the QUSDC to you.

## Where to go next

- [How it works](/docs/how-it-works): the intent, the windows and every state an intent can be in.
- [Security model](/docs/security): the guarantees, the assumptions behind them, and what each party can lose.
- [SDK](/docs/sdk) and [Widget](/docs/widget): integrate Landfall into a wallet or a website.
- [Integrations](/docs/integrations): accept USDC from other chains in a QIE application, with no contract for Arrive and Pay, and an adapter for Actions.
- [Recovery](/docs/recovery): finish or unwind any intent without this website.
