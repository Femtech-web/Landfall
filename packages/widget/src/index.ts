/**
 * Framework-free core of Landfall's widget: loads the hosted <landfall-pay> element, mounts it with typed options and
 * forwards its events. The React and Vue components and the Angular component are thin wrappers around this.
 */

export const DEFAULT_ORIGIN = "https://landfall-nu.vercel.app";

export type LandfallNetwork = "mainnet" | "testnet";
export type LandfallKind = "arrive" | "pay" | "action";
/** Where the USDC leaves from. A chain without a deployed escrow on that network falls back to Base. */
export type LandfallSource = "base" | "ethereum" | "arbitrum" | "optimism" | "baseSepolia" | "sepolia" | "arbitrumSepolia" | "optimismSepolia";

export interface LandfallPayOptions {
  network: LandfallNetwork;
  kind: LandfallKind;
  /** The chain the USDC leaves from; the user can still change it. Default: Base (Base Sepolia on testnet). */
  source?: LandfallSource | undefined;
  /** USDC to prefill, as a decimal string. */
  amount?: string | undefined;
  /** Arrive: the QIE address that receives the QUSDC (and the QIE for gas). */
  to?: string | undefined;
  /** Pay: the QIE ID to pay, such as "shop.qie". */
  name?: string | undefined;
  /** Action: the adapter's name, such as "ImoleAdapter". */
  adapter?: string | undefined;
  /** Action fields, as the adapter defines them. */
  invoice?: string | undefined;
  planId?: string | number | undefined;
  /** Deliver QIE for gas, paid for in the fee. Defaults to true for Arrive, false otherwise. */
  gas?: boolean | undefined;
  /** Hide the Arrive / Pay / Actions switch. */
  lock?: boolean | undefined;
}

export interface LandfallStatus {
  id: string;
  phase: "underway" | "landed" | "unwinding" | "refunded" | "expired" | "halted";
  outcome?: string | null;
}

export interface LandfallSubmitted {
  id: string;
}

export interface LandfallHandlers {
  /** Progress, for display. Confirm a payment on QIE (your contract, indexer or balance) before acting on it. */
  onStatus?: ((status: LandfallStatus) => void) | undefined;
  onSubmitted?: ((submitted: LandfallSubmitted) => void) | undefined;
}

export interface MountedLandfallPay {
  element: HTMLElement | null;
  /** Applies new options. Unchanged options never reload the frame, so re-renders cannot interrupt an intent. */
  update(options: LandfallPayOptions): void;
  destroy(): void;
}

/** DOM event names, safe in every framework's template syntax. */
export const LANDFALL_EVENTS = { status: "landfall-status", submitted: "landfall-submitted" } as const;

/** The element's attributes for a set of options; absent options are absent attributes. */
export function toAttributes(options: LandfallPayOptions): Record<string, string> {
  const attributes: Record<string, string> = { network: options.network, kind: options.kind };
  const optional: [string, string | number | undefined][] = [
    ["source", options.source],
    ["amount", options.amount],
    ["to", options.to],
    ["name", options.name],
    ["adapter", options.adapter],
    ["invoice", options.invoice],
    ["plan-id", options.planId],
  ];
  for (const [key, value] of optional) if (value !== undefined && value !== "") attributes[key] = String(value);
  if (options.gas !== undefined) attributes.gas = options.gas ? "yes" : "no";
  if (options.lock) attributes.lock = "";
  return attributes;
}

const loading = new Map<string, Promise<void>>();

/** Adds the hosted widget script once per origin and resolves when <landfall-pay> is defined. Safe during SSR. */
export function loadLandfallWidget(origin: string = DEFAULT_ORIGIN): Promise<void> {
  if (typeof window === "undefined" || typeof customElements === "undefined") return Promise.resolve();
  if (customElements.get("landfall-pay")) return Promise.resolve();
  let promise = loading.get(origin);
  if (!promise) {
    promise = new Promise<void>((resolve, reject) => {
      const src = `${origin}/widget/v1.js`;
      const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
      const script = existing ?? Object.assign(document.createElement("script"), { src, async: true });
      script.addEventListener("error", () => {
        loading.delete(origin);
        reject(new Error(`Landfall's widget could not be loaded from ${src}`));
      });
      if (!existing) document.head.append(script);
      void customElements.whenDefined("landfall-pay").then(() => resolve());
    });
    loading.set(origin, promise);
  }
  return promise;
}

function apply(element: HTMLElement, options: LandfallPayOptions) {
  const next = toAttributes(options);
  for (const name of ["network", "kind", "source", "amount", "to", "name", "adapter", "invoice", "plan-id", "gas", "lock"]) {
    const value = next[name];
    if (value === undefined) {
      if (element.hasAttribute(name)) element.removeAttribute(name);
    } else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }
}

/**
 * Mounts <landfall-pay> inside `container`. The element is created at once and upgrades when the widget script
 * defines it. Outside a browser it does nothing.
 */
export function mountLandfallPay(container: HTMLElement, options: LandfallPayOptions, handlers: LandfallHandlers = {}, origin: string = DEFAULT_ORIGIN): MountedLandfallPay {
  if (typeof window === "undefined" || typeof customElements === "undefined") return { element: null, update: () => undefined, destroy: () => undefined };
  const element = document.createElement("landfall-pay");
  element.style.display = "block";
  apply(element, options);
  const onStatus = (e: Event) => handlers.onStatus?.((e as CustomEvent<LandfallStatus>).detail);
  const onSubmitted = (e: Event) => handlers.onSubmitted?.((e as CustomEvent<LandfallSubmitted>).detail);
  element.addEventListener(LANDFALL_EVENTS.status, onStatus);
  element.addEventListener(LANDFALL_EVENTS.submitted, onSubmitted);
  container.append(element);
  void loadLandfallWidget(origin).catch((error: unknown) => console.error(error));
  return {
    element,
    update: (next) => apply(element, next),
    destroy: () => {
      element.removeEventListener(LANDFALL_EVENTS.status, onStatus);
      element.removeEventListener(LANDFALL_EVENTS.submitted, onSubmitted);
      element.remove();
    },
  };
}
