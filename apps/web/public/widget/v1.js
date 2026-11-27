/*
 * Landfall widget v1. Renders <landfall-pay> as an iframe of this Landfall host's /embed route and re-dispatches its
 * messages as DOM events ("landfall:status", "landfall:submitted"). No dependencies; the secret never touches the host.
 */
(() => {
  if (customElements.get("landfall-pay")) return;
  const script = document.currentScript;
  const origin = script ? new URL(script.src).origin : location.origin;
  const PARAMS = ["network", "kind", "amount", "to", "name", "adapter", "invoice", "plan-id", "gas"];

  class LandfallPay extends HTMLElement {
    connectedCallback() {
      const query = new URLSearchParams();
      for (const attr of PARAMS) {
        const value = this.getAttribute(attr);
        if (value !== null) query.set(attr === "plan-id" ? "planId" : attr, value);
      }
      if (this.hasAttribute("lock")) query.set("lock", "");
      const frame = document.createElement("iframe");
      frame.src = `${origin}/embed?${query}`;
      frame.title = "Landfall";
      frame.allow = "clipboard-write";
      frame.style.cssText = "width:100%;max-width:520px;height:640px;border:0;border-radius:16px;display:block;";
      this.replaceChildren(frame);
      this.onMessage = (event) => {
        if (event.origin !== origin || event.source !== frame.contentWindow || event.data?.source !== "landfall") return;
        const { type, ...detail } = event.data;
        if (type === "resize") frame.style.height = `${Math.ceil(detail.height)}px`;
        else this.dispatchEvent(new CustomEvent(`landfall:${type}`, { detail, bubbles: true }));
      };
      window.addEventListener("message", this.onMessage);
    }

    disconnectedCallback() {
      window.removeEventListener("message", this.onMessage);
    }
  }

  customElements.define("landfall-pay", LandfallPay);
})();
