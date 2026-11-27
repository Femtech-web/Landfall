// @vitest-environment node
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createSSRApp, h } from "vue";
import { renderToString as renderVue } from "vue/server-renderer";
import { describe, expect, it } from "vitest";

import { loadLandfallWidget, mountLandfallPay } from "../src/index.js";
import { LandfallPay as ReactPay } from "../src/react.js";
import { LandfallPay as VuePay } from "../src/vue.js";

describe("server rendering (Next.js, Nuxt): no browser globals are touched", () => {
  it("core is a no-op outside a browser", async () => {
    await expect(loadLandfallWidget()).resolves.toBeUndefined();
    const mounted = mountLandfallPay({} as HTMLElement, { network: "mainnet", kind: "pay", name: "shop.qie" });
    expect(mounted.element).toBeNull();
    expect(() => mounted.destroy()).not.toThrow();
  });

  it("React renders only its container on the server", () => {
    expect(renderToString(createElement(ReactPay, { network: "mainnet", kind: "pay", name: "shop.qie", className: "pay" }))).toBe('<div class="pay"></div>');
  });

  it("Vue renders only its container on the server", async () => {
    expect(await renderVue(createSSRApp({ render: () => h(VuePay, { network: "mainnet", kind: "pay", name: "shop.qie" }) }))).toBe("<div></div>");
  });
});
