# Widget

The widget puts Landfall inside your app: wallet connection, the review, the signature, live tracking and the recovery file. Your user pays with USDC on Base, Ethereum, Arbitrum or OP Mainnet; your app receives a completed action on QIE.
- It is an iframe of this site's `/embed` route, so your page never handles the secret or the claim key.
- It works the same in plain HTML, React, Next.js, Vue, Nuxt and Angular. Choose your framework once below, and every example on this page follows.

## Install

<!-- tabs -->
```html HTML
<!-- No build step: one script tag, anywhere in the page. -->
<script src="https://landfall-nu.vercel.app/widget/v1.js" defer></script>
```
```bash React
npm install @uselandfall/widget
```
```bash Next.js
npm install @uselandfall/widget
```
```bash Vue
npm install @uselandfall/widget
```
```bash Angular
npm install @uselandfall/widget
# Angular compiles components with its own compiler, so the component ships as source:
cp node_modules/@uselandfall/widget/angular/landfall-pay.component.ts src/app/
```
```bash JavaScript
# Svelte, Solid, Lit, or no framework, with a bundler
npm install @uselandfall/widget
```
<!-- /tabs -->

`@uselandfall/widget` has no dependencies. React and Vue are optional peer dependencies, used only by their own entry points. If you would rather not add a package, copy `packages/widget/src` from the repository: three small files, MIT-licensed.

## Add it to a page

This takes a payment to a QIE ID. The same component does Arrive and Actions: see Options below.

<!-- tabs -->
```html HTML
<landfall-pay network="mainnet" kind="pay" name="shop.qie" amount="25" lock></landfall-pay>

<script>
  document.querySelector("landfall-pay").addEventListener("landfall-status", (event) => {
    const { id, phase, outcome } = event.detail;
    if (phase === "landed") checkOrderOnQie(id); // your own check: see "Confirm on QIE"
  });
</script>
```
```tsx React
import { LandfallPay } from "@uselandfall/widget/react";

export function Checkout({ total }: { total: string }) {
  return (
    <LandfallPay
      network="mainnet"
      kind="pay"
      name="shop.qie"
      amount={total}
      lock
      onStatus={(s) => s.phase === "landed" && checkOrderOnQie(s.id)}
    />
  );
}
```
```tsx Next.js
// app/checkout/pay.tsx
// The component is already marked "use client" and renders only an empty <div> on the server.
// A Server Component can render it as long as it passes no functions; with handlers, use a Client Component:
"use client";

import { LandfallPay } from "@uselandfall/widget/react";
import { useRouter } from "next/navigation";

export function Pay({ total }: { total: string }) {
  const router = useRouter();
  return <LandfallPay network="mainnet" kind="pay" name="shop.qie" amount={total} lock onStatus={(s) => s.phase === "landed" && router.refresh()} />;
}
```
```vue Vue
<script setup lang="ts">
import { LandfallPay } from "@uselandfall/widget/vue";
import type { LandfallStatus } from "@uselandfall/widget";

const props = defineProps<{ total: string }>();
function onStatus(s: LandfallStatus) {
  if (s.phase === "landed") checkOrderOnQie(s.id);
}
</script>

<template>
  <!-- Safe under SSR, so Nuxt needs no <ClientOnly>. -->
  <LandfallPay network="mainnet" kind="pay" name="shop.qie" :amount="props.total" lock @status="onStatus" />
</template>
```
```ts Angular
import { Component, input } from "@angular/core";
import type { LandfallStatus } from "@uselandfall/widget";

import { LandfallPayComponent } from "./landfall-pay.component";

@Component({
  selector: "app-checkout",
  imports: [LandfallPayComponent],
  template: `<landfall-widget network="mainnet" kind="pay" name="shop.qie" [amount]="total()" [lock]="true" (status)="onStatus($event)" />`,
})
export class CheckoutComponent {
  total = input.required<string>();
  onStatus(s: LandfallStatus) {
    if (s.phase === "landed") checkOrderOnQie(s.id);
  }
}
```
```ts JavaScript
import { mountLandfallPay } from "@uselandfall/widget";

const checkout = mountLandfallPay(
  document.querySelector("#pay")!,
  { network: "mainnet", kind: "pay", name: "shop.qie", amount: "25", lock: true },
  { onStatus: (s) => s.phase === "landed" && checkOrderOnQie(s.id) },
);

checkout.update({ network: "mainnet", kind: "pay", name: "shop.qie", amount: "30", lock: true }); // when the cart changes
checkout.destroy(); // when the view goes away
```
<!-- /tabs -->

The component and the element follow their props: change `amount`, and the widget follows. Unchanged values never reload it, so re-rendering your page cannot interrupt a payment. An intent that is already signed carries on, and the widget keeps tracking it.

In Angular you can also use the element without the component. Add `CUSTOM_ELEMENTS_SCHEMA` and the script tag, then bind `(landfall-status)="onStatus($event.detail)"`. The hyphenated event names exist so that every template syntax can bind them.

## Options

| HTML attribute | Prop (React, Vue, Angular, JavaScript) | Values |
|---|---|---|
| `network` | `network` | `mainnet` or `testnet` (the sandbox) |
| `kind` | `kind` | `arrive`, `pay` or `action` |
| `source` | `source` | The chain the USDC leaves from: `base` (default), `ethereum`, `arbitrum` or `optimism`. The user can still change it |
| `amount` | `amount` | USDC to prefill, such as `"25"` |
| `to` | `to` | Arrive: the QIE address that receives the QUSDC and the QIE for gas |
| `name` | `name` | Pay: the QIE ID, such as `shop.qie` |
| `adapter` | `adapter` | Action: the adapter, such as `ImoleAdapter` on mainnet |
| `plan-id`, `invoice` | `planId`, `invoice` | Action: the adapter's own fields |
| `gas` | `gas` | `yes`/`no` (prop: `true`/`false`). Deliver QIE for gas, paid in the fee; defaults to on for Arrive only |
| `lock` | `lock` | Present (prop: `true`) to hide the Arrive / Pay / Actions switch |
| none | `origin` | The Landfall host serving the widget. Default: `https://landfall-nu.vercel.app` |

## Events

| DOM event | React | Vue | Angular | `detail` |
|---|---|---|---|---|
| `landfall-status` | `onStatus` | `@status` | `(status)` | `{ id, phase, outcome }` |
| `landfall-submitted` | `onSubmitted` | `@submitted` | `(submitted)` | `{ id }`: the intent's id, once signed |

`phase` is one of:
- `underway`
- `landed`, with `outcome`: `executed`, or one of the deliver-to-fallback outcomes such as `actionFailed`
- `unwinding`
- `refunded`
- `expired`
- `halted`: the client stopped to protect the user

The older names `landfall:status` and `landfall:submitted` are still sent.

## Confirm on QIE

Events are progress, not proof. Before you ship an order, read the result on QIE: your contract's event, your indexer, or your own balance.

**Example.** The basic checkout example (`examples/basic-checkout`) marks an order paid only when the shop's own QUSDC balance on QIE rises. If a QIE ID stopped pointing to the shop before settlement, Landfall delivers to the payer's own address instead, and the shop's balance does not move.

**Where these are used** (all listed under [Integrations](/docs/integrations)):
- `examples/basic-checkout`: a static shop page using Pay.
- `examples/imole-integration`: a Vue app paying an Action into Imole's public demo kit with `@uselandfall/widget/vue`; it prices the payment with `@uselandfall/sdk` and reads `kitStatus` itself.
- `examples/sureword`: a full React application that funds reserves on QIE from Base through `@uselandfall/widget/react`.
- [Live merchant demo](https://landfall-nu.vercel.app/widget/demo.html): an Action against the testnet sandbox merchant.

## Iframe only

```html
<iframe src="https://landfall-nu.vercel.app/embed?network=testnet&kind=pay&name=bola.qie&amount=1"
        style="width:100%;max-width:480px;height:720px;border:0" allow="clipboard-write"></iframe>
```

The plain iframe takes the same options as query parameters, with `planId` for `plan-id`. It sends no events to your page unless you listen for its messages yourself, which is what `v1.js` does.

## Under the hood

Browsers keep an iframe's storage separate for each site that embeds it. The widget therefore offers a recovery file for every intent. Opened on this site's [Recover](/recover) page, or used with the CLI, that file finishes or refunds the intent from anywhere.
