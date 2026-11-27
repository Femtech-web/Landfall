import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Defines <landfall-pay> from the hosted script itself (apps/web/public/widget/v1.js), as a browser would. */
export function defineWidget() {
  if (customElements.get("landfall-pay")) return;
  new Function(readFileSync(resolve(import.meta.dirname, "../../../apps/web/public/widget/v1.js"), "utf8"))();
}

/** A message from the widget's frame, as Landfall's /embed route posts it. */
export function postFromFrame(element: Element, data: Record<string, unknown>) {
  const frame = element.querySelector("iframe")!;
  window.dispatchEvent(new MessageEvent("message", { data: { source: "landfall", ...data }, origin: location.origin, source: frame.contentWindow }));
}

export const frameSrc = (root: ParentNode) => new URL(root.querySelector("landfall-pay iframe, iframe")!.getAttribute("src")!);

/** The widget re-renders on a microtask after attribute changes. */
export const settle = () => new Promise((r) => setTimeout(r, 0));
