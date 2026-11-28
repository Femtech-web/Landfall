// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";

import { defineWidget, frameSrc, postFromFrame, settle } from "./helpers.js";

beforeAll(defineWidget);

const mount = (html: string) => {
  document.body.innerHTML = html;
  return document.querySelector("landfall-pay") as HTMLElement & Record<string, unknown>;
};

describe("<landfall-pay> (the hosted v1.js)", () => {
  it("renders its attributes into the embed URL", () => {
    const el = mount(`<landfall-pay network="mainnet" kind="action" source="ethereum" adapter="ImoleAdapter" plan-id="2" amount="0.2" lock></landfall-pay>`);
    const src = frameSrc(el);
    expect(src.pathname).toBe("/embed");
    expect(Object.fromEntries(src.searchParams)).toEqual({ network: "mainnet", kind: "action", source: "ethereum", adapter: "ImoleAdapter", planId: "2", amount: "0.2", lock: "" });
  });

  it("follows attribute changes, once per batch, and never reloads for unchanged values", async () => {
    const el = mount(`<landfall-pay network="testnet" kind="pay" name="bola.qie" amount="1"></landfall-pay>`);
    const frame = el.querySelector("iframe")!;
    const writes = vi.spyOn(frame, "setAttribute");
    el.setAttribute("amount", "5");
    el.setAttribute("name", "shop.qie");
    await settle();
    expect(writes).toHaveBeenCalledTimes(1);
    expect(frameSrc(el).searchParams.get("amount")).toBe("5");
    expect(frameSrc(el).searchParams.get("name")).toBe("shop.qie");
    el.setAttribute("amount", "5");
    await settle();
    expect(writes).toHaveBeenCalledTimes(1);
  });

  it("mirrors properties to attributes, for frameworks that bind properties", async () => {
    const el = mount(`<landfall-pay network="testnet" kind="arrive"></landfall-pay>`);
    el.amount = "3";
    el.planId = 7;
    el.gas = false;
    el.lock = true;
    await settle();
    expect(el.getAttribute("amount")).toBe("3");
    expect(el.getAttribute("plan-id")).toBe("7");
    expect(el.getAttribute("gas")).toBe("no");
    expect(el.hasAttribute("lock")).toBe(true);
    expect(frameSrc(el).searchParams.get("gas")).toBe("no");
    el.amount = null;
    await settle();
    expect(el.hasAttribute("amount")).toBe(false);
  });

  it("keeps properties set before the element was defined", () => {
    const late = document.createElement("div");
    late.innerHTML = `<landfall-pay network="testnet" kind="pay"></landfall-pay>`;
    const pending = late.firstElementChild as HTMLElement & Record<string, unknown>;
    // Already defined here, so emulate an own property shadowing the setter, as an unupgraded element would hold.
    Object.defineProperty(pending, "amount", { value: "9", writable: true, configurable: true, enumerable: true });
    document.body.replaceChildren(late);
    expect(pending.getAttribute("amount")).toBe("9");
    expect(frameSrc(pending).searchParams.get("amount")).toBe("9");
  });

  it("re-dispatches its frame's messages under both event names, and only from its own frame", () => {
    const el = mount(`<landfall-pay network="testnet" kind="pay" name="bola.qie"></landfall-pay>`);
    const hyphen = vi.fn();
    const colon = vi.fn();
    el.addEventListener("landfall-status", (e) => hyphen((e as CustomEvent).detail));
    el.addEventListener("landfall:status", (e) => colon((e as CustomEvent).detail));
    postFromFrame(el, { type: "status", id: "0xabc", phase: "landed", outcome: "executed" });
    expect(hyphen).toHaveBeenCalledWith({ id: "0xabc", phase: "landed", outcome: "executed" });
    expect(colon).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new MessageEvent("message", { data: { source: "landfall", type: "status", id: "0xevil", phase: "landed" }, origin: location.origin, source: window }));
    window.dispatchEvent(new MessageEvent("message", { data: { source: "landfall", type: "status", id: "0xevil", phase: "landed" }, origin: "https://evil.example", source: el.querySelector("iframe")!.contentWindow }));
    expect(hyphen).toHaveBeenCalledTimes(1);
  });

  it("sizes its frame from the embed's resize messages", () => {
    const el = mount(`<landfall-pay network="testnet" kind="pay"></landfall-pay>`);
    postFromFrame(el, { type: "resize", height: 712.4 });
    expect(el.querySelector("iframe")!.style.height).toBe("713px");
  });
});
