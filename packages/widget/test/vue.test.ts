// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import { createApp, h, nextTick, ref } from "vue";

import type { LandfallStatus } from "../src/index.js";
import { LandfallPay } from "../src/vue.js";
import { defineWidget, frameSrc, postFromFrame, settle } from "./helpers.js";

beforeAll(defineWidget);

describe("Vue: <LandfallPay />", () => {
  it("follows reactive props, emits status, and unmounts cleanly", async () => {
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    const amount = ref("1");
    const seen: LandfallStatus[] = [];
    const app = createApp({
      render: () => h(LandfallPay, { network: "testnet", kind: "pay", name: "bola.qie", amount: amount.value, lock: true, origin: location.origin, onStatus: (s: LandfallStatus) => seen.push(s) }),
    });
    app.mount(host);
    expect(Object.fromEntries(frameSrc(host).searchParams)).toEqual({ network: "testnet", kind: "pay", name: "bola.qie", amount: "1", lock: "" });

    amount.value = "6";
    await nextTick();
    await settle();
    expect(frameSrc(host).searchParams.get("amount")).toBe("6");

    postFromFrame(host.querySelector("landfall-pay")!, { type: "status", id: "0x3", phase: "refunded" });
    expect(seen).toEqual([{ id: "0x3", phase: "refunded" }]);

    app.unmount();
    expect(host.querySelectorAll("landfall-pay")).toHaveLength(0);
  });
});
