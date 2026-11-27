// @vitest-environment jsdom
import "@angular/compiler";

import { Component, provideZonelessChangeDetection, signal } from "@angular/core";
import { TestBed, getTestBed } from "@angular/core/testing";
import { BrowserTestingModule, platformBrowserTesting } from "@angular/platform-browser/testing";
import { beforeAll, describe, expect, it } from "vitest";

import { LandfallPayComponent } from "../angular/landfall-pay.component.js";
import type { LandfallStatus } from "../src/index.js";
import { defineWidget, frameSrc, postFromFrame, settle } from "./helpers.js";

beforeAll(() => {
  defineWidget();
  getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
});

@Component({
  standalone: true,
  imports: [LandfallPayComponent],
  template: `<landfall-widget network="testnet" kind="pay" name="bola.qie" [amount]="amount()" [lock]="true" [origin]="origin" (status)="seen.push($event)" />`,
})
class Host {
  amount = signal("1");
  origin = location.origin;
  seen: LandfallStatus[] = [];
}

describe("Angular: <landfall-widget>", () => {
  it("mounts in the browser, follows inputs, emits status, and cleans up on destroy", async () => {
    TestBed.configureTestingModule({ imports: [Host], providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(Object.fromEntries(frameSrc(host).searchParams)).toEqual({ network: "testnet", kind: "pay", name: "bola.qie", amount: "1", lock: "" });

    fixture.componentInstance.amount.set("8");
    await fixture.whenStable();
    await settle();
    expect(frameSrc(host).searchParams.get("amount")).toBe("8");

    postFromFrame(host.querySelector("landfall-pay")!, { type: "status", id: "0x4", phase: "landed", outcome: "executed" });
    expect(fixture.componentInstance.seen).toEqual([{ id: "0x4", phase: "landed", outcome: "executed" }]);

    fixture.destroy();
    expect(host.querySelectorAll("landfall-pay")).toHaveLength(0);
  });
});
