# @uselandfall/widget

Landfall's checkout widget for any web app. Your user pays with USDC on Base, Ethereum, Arbitrum or OP Mainnet, in one signature and with no gas; your app receives a completed action on QIE:
- **Arrive:** QUSDC plus QIE for gas.
- **Pay:** a payment to a QIE ID.
- **Action:** a call into your contract.

It has no dependencies. React and Vue are optional peers. It is safe under server rendering (Next.js, Nuxt, Angular SSR).

```bash
npm install @uselandfall/widget
```

## React and Next.js

```tsx
import { LandfallPay } from "@uselandfall/widget/react";

<LandfallPay network="mainnet" kind="pay" name="shop.qie" amount="25" lock onStatus={(s) => s.phase === "landed" && checkOrderOnQie(s.id)} />;
```

The component is marked `"use client"`. A Server Component can render it if it passes no functions; to pass `onStatus`, render it from a Client Component.

## Vue and Nuxt

```vue
<script setup lang="ts">
import { LandfallPay } from "@uselandfall/widget/vue";
</script>

<template>
  <LandfallPay network="mainnet" kind="pay" name="shop.qie" amount="25" lock @status="(s) => s.phase === 'landed' && checkOrderOnQie(s.id)" />
</template>
```

## Angular

Copy `angular/landfall-pay.component.ts` into your app: Angular compiles components with its own compiler. Then:

```html
<landfall-widget network="mainnet" kind="pay" name="shop.qie" amount="25" [lock]="true" (status)="onStatus($event)" />
```

## Plain HTML, or any other framework

```html
<script src="https://landfall-nu.vercel.app/widget/v1.js" defer></script>
<landfall-pay network="mainnet" kind="pay" name="shop.qie" amount="25" lock></landfall-pay>
```

From a bundler, `mountLandfallPay(container, options, { onStatus })` returns `{ update, destroy }`.

## Options and events

| Option | Values |
|---|---|
| `network` | `mainnet` or `testnet` |
| `kind` | `arrive`, `pay` or `action` |
| `source` | The chain the USDC leaves from: `base` (default), `ethereum`, `arbitrum` or `optimism`; the user can still change it |
| `amount` | USDC to prefill |
| `to` | Arrive: the receiving QIE address |
| `name` | Pay: the QIE ID |
| `adapter`, `planId`, `invoice` | Action: the adapter and its fields |
| `gas` | Deliver QIE for gas, paid in the fee (on by default for Arrive only) |
| `lock` | Hide the mode switch |
| `origin` | The Landfall host (default `https://landfall-nu.vercel.app`) |

**Events.** `status` carries `{ id, phase, outcome }`, where `phase` is `underway`, `landed`, `unwinding`, `refunded`, `expired` or `halted`. `submitted` carries `{ id }`. On the element they are the DOM events `landfall-status` and `landfall-submitted`.

**Events are progress, not proof.** Confirm a payment on QIE (your contract's event, your indexer or your balance) before you act on it.

Full guide: https://landfall-nu.vercel.app/docs/widget
