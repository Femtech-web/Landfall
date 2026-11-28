/*
 * Landfall widget v1. Renders <landfall-pay> as an iframe of this Landfall host's /embed route and re-dispatches its
 * messages as DOM events: "landfall-status" and "landfall-submitted", plus the original "landfall:status" and
 * "landfall:submitted". Attributes and properties may change at any time and the frame follows them, so frameworks
 * can bind either. No dependencies; the secret never touches the host.
 */
(() => {
  if (customElements.get("landfall-pay")) return;
  const script = document.currentScript;
  const origin = script ? new URL(script.src).origin : location.origin;
  // Attribute → /embed query parameter.
  const PARAMS = { network: "network", kind: "kind", source: "source", amount: "amount", to: "to", name: "name", adapter: "adapter", invoice: "invoice", "plan-id": "planId", gas: "gas", lock: "lock" };
  const property = (attr) => attr.replace(/-(\w)/g, (_, c) => c.toUpperCase());

  class LandfallPay extends HTMLElement {
    static get observedAttributes() {
      return Object.keys(PARAMS);
    }

    connectedCallback() {
      // A framework may have set properties before this element was defined; route them through the setters.
      for (const attr of Object.keys(PARAMS)) {
        const prop = property(attr);
        if (Object.prototype.hasOwnProperty.call(this, prop)) {
          const value = this[prop];
          delete this[prop];
          this[prop] = value;
        }
      }
      if (!this.frame) {
        this.frame = document.createElement("iframe");
        this.frame.title = "Landfall";
        this.frame.allow = "clipboard-write";
        this.frame.style.cssText = "width:100%;max-width:520px;height:640px;border:0;border-radius:16px;display:block;";
      }
      this.replaceChildren(this.frame);
      this.render();
      this.onMessage = (event) => {
        if (event.origin !== origin || event.source !== this.frame.contentWindow || event.data?.source !== "landfall") return;
        const { type, source: _source, ...detail } = event.data;
        if (type === "resize") {
          this.frame.style.height = `${Math.ceil(detail.height)}px`;
          return;
        }
        for (const name of [`landfall-${type}`, `landfall:${type}`]) {
          this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
        }
      };
      window.addEventListener("message", this.onMessage);
    }

    disconnectedCallback() {
      window.removeEventListener("message", this.onMessage);
    }

    attributeChangedCallback() {
      if (!this.frame || this.pending) return;
      // Several attributes often change together; rebuild the frame once.
      this.pending = true;
      queueMicrotask(() => {
        this.pending = false;
        this.render();
      });
    }

    render() {
      const query = new URLSearchParams();
      for (const [attr, param] of Object.entries(PARAMS)) {
        const value = this.getAttribute(attr);
        if (value !== null) query.set(param, value);
      }
      const src = `${origin}/embed?${query}`;
      // Unchanged attributes never reload the frame, so a re-render cannot interrupt an intent in progress.
      if (this.frame.getAttribute("src") !== src) this.frame.setAttribute("src", src);
    }
  }

  // Properties mirror attributes, for frameworks that bind properties (Angular, Vue, React 19).
  for (const attr of Object.keys(PARAMS)) {
    Object.defineProperty(LandfallPay.prototype, property(attr), {
      configurable: true,
      get() {
        return attr === "lock" ? this.hasAttribute("lock") : this.getAttribute(attr);
      },
      set(value) {
        if (attr === "lock") this.toggleAttribute("lock", value !== false && value !== null && value !== undefined && value !== "false");
        else if (attr === "gas" && typeof value === "boolean") this.setAttribute("gas", value ? "yes" : "no");
        else if (value === null || value === undefined || value === "") this.removeAttribute(attr);
        else this.setAttribute(attr, String(value));
      },
    });
  }

  customElements.define("landfall-pay", LandfallPay);
})();
