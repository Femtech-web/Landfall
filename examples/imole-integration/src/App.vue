<script setup lang="ts">
import type { Quote, QuoteCosts } from "@uselandfall/sdk";
import { LandfallPay, type LandfallStatus, type LandfallSubmitted } from "@uselandfall/widget/vue";
import { formatUnits } from "viem";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { AMOUNT, EXPLORER, IMOLE, type Kit, PLAN_ID, SOURCES, type Source, kitStatus, price } from "./imole";

const source = ref<Source>("base");
const kit = ref<Kit | null>(null);
const kitError = ref(false);
const quote = ref<Quote | null>(null);
const quoteError = ref<string | null>(null);
const log = ref<string[]>([]);

const COSTS: [keyof QuoteCosts, string][] = [
  ["sourceGas", "Gas on the chain you pay from"],
  ["destinationGas", "QIE gas for the fill"],
  ["claimGas", "Gas for your claim on QIE"],
  ["gasDrop", "QIE for your own gas"],
  ["rebalancing", "Rebalancing"],
  ["margin", "Filler margin"],
];

const costLines = computed(() => COSTS.map(([key, label]) => ({ key, label, value: quote.value?.costs?.[key] ?? 0n })).filter((c) => c.value > 0n));

const usdc = (v: bigint) => Number(formatUnits(v, 6)).toFixed(6);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

async function refreshKit() {
  try {
    kit.value = await kitStatus();
    kitError.value = false;
  } catch {
    kitError.value = true;
  }
}

async function refreshQuote() {
  const asked = source.value;
  quote.value = null;
  quoteError.value = null;
  try {
    const q = await price(asked);
    if (asked === source.value) quote.value = q;
  } catch (error) {
    if (asked === source.value) quoteError.value = (error as Error).message;
  }
}

function onSubmitted(s: LandfallSubmitted) {
  log.value.push(`submitted ${s.id.slice(0, 10)}…`);
}

function onStatus(s: LandfallStatus) {
  log.value.push(`status ${s.phase}${s.outcome ? ` (${s.outcome})` : ""}`);
  // The page trusts the chain, not the widget: it re-reads the kit once Landfall reports the payment landed.
  if (s.phase === "landed") void refreshKit();
}

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void refreshKit();
  void refreshQuote();
  timer = setInterval(refreshKit, 30_000);
});
onBeforeUnmount(() => clearInterval(timer));
watch(source, refreshQuote);
</script>

<template>
  <main>
    <section>
      <p class="tag">Example integration · Imole pay-as-you-go solar</p>
      <h1>Top up a solar kit on QIE with USDC you already hold.</h1>
      <p>
        Imole sells solar kits on QIE that run while their plan is paid. This page pays toward Imole's <strong>public demo kit</strong>
        (plan {{ PLAN_ID }}) through Landfall: the payer signs once on the chain their USDC is on, and QUSDC reaches Imole's contract on QIE.
        If the plan cannot take it, the QUSDC goes to the payer's own address on QIE instead.
      </p>

      <div class="card">
        <div class="kit">
          <div class="sun" :class="{ off: !kit?.on }" aria-hidden="true"></div>
          <div>
            <p class="state" :class="kit?.on ? 'on' : 'off'">
              {{ kitError && !kit ? "QIE is not answering; try again shortly." : !kit ? "Reading the kit…" : kit.on ? "Powered" : "Off: unpaid time ran out" }}
            </p>
            <p v-if="kit" class="note tight">{{ kit.on ? `${Math.floor(Number(kit.secondsLeft) / 60)} min of power left` : "A payment switches it back on." }}</p>
          </div>
        </div>
        <dl>
          <dt>Plan</dt>
          <dd>{{ PLAN_ID }} (Imole's demo kit)</dd>
          <dt>Contract</dt>
          <dd><a :href="`${EXPLORER}/address/${IMOLE}`" target="_blank" rel="noreferrer">{{ short(IMOLE) }}</a></dd>
          <dt>Paid so far</dt>
          <dd>{{ kit ? `${kit.percentPaid}% of the plan` : "—" }}</dd>
        </dl>
      </div>

      <div class="card">
        <p class="tag">Pay from</p>
        <div class="chains" role="radiogroup" aria-label="Chain your USDC is on">
          <button
            v-for="s in SOURCES"
            :key="s.key"
            type="button"
            role="radio"
            :aria-checked="source === s.key"
            :class="{ active: source === s.key }"
            @click="source = s.key"
          >
            {{ s.label }}
          </button>
        </div>
        <p class="tag spaced">Price now, from Landfall's relayer</p>
        <dl v-if="quote">
          <dt>You pay</dt>
          <dd>{{ usdc(quote.amountIn) }} USDC</dd>
          <dt>Reaches the plan</dt>
          <dd>{{ usdc(quote.amountOut) }} QUSDC</dd>
          <dt>Fee</dt>
          <dd>{{ usdc(quote.amountIn - quote.amountOut) }} USDC</dd>
          <template v-for="c in costLines" :key="c.key">
            <dt class="sub">{{ c.label }}</dt>
            <dd class="sub">{{ usdc(c.value) }}</dd>
          </template>
        </dl>
        <p v-else class="note">{{ quoteError ?? "Asking for a price…" }}</p>
        <p class="note">Read with <code>@uselandfall/sdk</code>. The widget asks for its own quote at review, and that is the one you sign.</p>
      </div>

      <div class="card">
        <p class="tag">Events from the widget</p>
        <div class="log">{{ log.length ? log.join("\n") : "waiting…" }}</div>
      </div>

      <p class="note">
        Imole's README invites small payments to the demo kit. Do not pay off plans, and do not read this page as a partnership: Landfall
        and Imole are independent.
      </p>
    </section>

    <LandfallPay
      network="mainnet"
      kind="action"
      adapter="ImoleAdapter"
      :plan-id="PLAN_ID"
      :amount="AMOUNT"
      :source="source"
      lock
      @status="onStatus"
      @submitted="onSubmitted"
    />
  </main>
</template>
