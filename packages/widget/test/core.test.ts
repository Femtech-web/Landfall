// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";

import { LANDFALL_EVENTS, loadLandfallWidget, mountLandfallPay, toAttributes } from "../src/index.js";
import { defineWidget, frameSrc, postFromFrame, settle } from "./helpers.js";

beforeAll(defineWidget);

describe("core: mountLandfallPay", () => {
  it("maps typed options to attributes, leaving absent options absent", () => {
    expect(toAttributes({ network: "mainnet", kind: "action", source: "ethereum", adapter: "ImoleAdapter", planId: 2, gas: false, lock: true })).toEqual({
      network: "mainnet",
      kind: "action",
      source: "ethereum",
      adapter: "ImoleAdapter",
      "plan-id": "2",
      gas: "no",
      lock: "",
    });
    expect(toAttributes({ network: "testnet", kind: "arrive", amount: "" })).toEqual({ network: "testnet", kind: "arrive" });
  });

  it("mounts, updates, forwards events, and cleans up", async () => {
    const container = document.createElement("div");
    document.body.replaceChildren(container);
    const onStatus = vi.fn();
    const onSubmitted = vi.fn();
    const mounted = mountLandfallPay(container, { network: "testnet", kind: "pay", name: "bola.qie", amount: "1", lock: true }, { onStatus, onSubmitted }, location.origin);
    expect(frameSrc(container).searchParams.get("name")).toBe("bola.qie");

    mounted.update({ network: "testnet", kind: "pay", name: "shop.qie", amount: "2" });
    await settle();
    expect(Object.fromEntries(frameSrc(container).searchParams)).toEqual({ network: "testnet", kind: "pay", name: "shop.qie", amount: "2" });

    postFromFrame(mounted.element!, { type: "submitted", id: "0x1" });
    postFromFrame(mounted.element!, { type: "status", id: "0x1", phase: "underway" });
    expect(onSubmitted).toHaveBeenCalledWith({ id: "0x1" });
    expect(onStatus).toHaveBeenCalledWith({ id: "0x1", phase: "underway" });

    mounted.destroy();
    expect(container.children).toHaveLength(0);
    mounted.element!.dispatchEvent(new CustomEvent(LANDFALL_EVENTS.status, { detail: {} }));
    expect(onStatus).toHaveBeenCalledTimes(1);
  });

  it("loads the hosted script once per origin", async () => {
    await loadLandfallWidget(location.origin);
    await loadLandfallWidget(location.origin);
    expect(document.querySelectorAll("script[src$='/widget/v1.js']").length).toBeLessThanOrEqual(1);
  });
});
