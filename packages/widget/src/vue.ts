import { type PropType, defineComponent, h, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { type LandfallKind, type LandfallNetwork, type LandfallPayOptions, type LandfallSource, type LandfallStatus, type LandfallSubmitted, type MountedLandfallPay, mountLandfallPay } from "./index.js";

export type { LandfallPayOptions, LandfallStatus, LandfallSubmitted } from "./index.js";

/** Landfall's widget as a Vue 3 component. Emits `status` and `submitted`; safe under SSR (Nuxt). */
export const LandfallPay = defineComponent({
  name: "LandfallPay",
  props: {
    network: { type: String as PropType<LandfallNetwork>, required: true },
    kind: { type: String as PropType<LandfallKind>, required: true },
    source: String as PropType<LandfallSource>,
    amount: String,
    to: String,
    name: String,
    adapter: String,
    invoice: String,
    planId: [String, Number],
    gas: { type: Boolean, default: undefined },
    lock: { type: Boolean, default: false },
    origin: String,
  },
  emits: {
    status: (_status: LandfallStatus) => true,
    submitted: (_submitted: LandfallSubmitted) => true,
  },
  setup(props, { emit }) {
    const container = ref<HTMLElement>();
    let mounted: MountedLandfallPay | null = null;
    const options = (): LandfallPayOptions => ({
      network: props.network,
      kind: props.kind,
      ...(props.source !== undefined ? { source: props.source } : {}),
      ...(props.amount !== undefined ? { amount: props.amount } : {}),
      ...(props.to !== undefined ? { to: props.to } : {}),
      ...(props.name !== undefined ? { name: props.name } : {}),
      ...(props.adapter !== undefined ? { adapter: props.adapter } : {}),
      ...(props.invoice !== undefined ? { invoice: props.invoice } : {}),
      ...(props.planId !== undefined ? { planId: props.planId } : {}),
      ...(props.gas !== undefined ? { gas: props.gas } : {}),
      lock: props.lock,
    });
    onMounted(() => {
      mounted = mountLandfallPay(container.value!, options(), { onStatus: (s) => emit("status", s), onSubmitted: (s) => emit("submitted", s) }, props.origin);
    });
    watch(options, (next) => mounted?.update(next), { deep: true });
    onBeforeUnmount(() => {
      mounted?.destroy();
      mounted = null;
    });
    return () => h("div", { ref: container });
  },
});
