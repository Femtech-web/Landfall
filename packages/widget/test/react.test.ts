// @vitest-environment jsdom
import { StrictMode, act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { LandfallPay, type LandfallPayProps } from "../src/react.js";
import { defineWidget, frameSrc, postFromFrame, settle } from "./helpers.js";

beforeAll(() => {
  defineWidget();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

describe("React: <LandfallPay />", () => {
  it("mounts once under StrictMode, follows props, calls the latest handlers, and unmounts cleanly", async () => {
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    const root = createRoot(host);
    const first = vi.fn();
    const second = vi.fn();
    const render = (props: Partial<LandfallPayProps>) =>
      act(() => root.render(createElement(StrictMode, null, createElement(LandfallPay, { network: "testnet", kind: "pay", name: "bola.qie", amount: "1", origin: location.origin, ...props }))));

    await render({ onStatus: first });
    expect(host.querySelectorAll("landfall-pay")).toHaveLength(1);
    expect(frameSrc(host).searchParams.get("amount")).toBe("1");

    await render({ amount: "4", onStatus: second });
    await act(settle);
    expect(frameSrc(host).searchParams.get("amount")).toBe("4");

    postFromFrame(host.querySelector("landfall-pay")!, { type: "status", id: "0x2", phase: "landed", outcome: "executed" });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ id: "0x2", phase: "landed", outcome: "executed" });

    await act(() => root.unmount());
    expect(host.querySelectorAll("landfall-pay")).toHaveLength(0);
  });
});
