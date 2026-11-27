import { ActionKind, INTENT_VERSION, type Intent } from "@landfall/protocol";
import { zeroAddress, zeroHash } from "viem";
import { describe, expect, it } from "vitest";

import { type ChainView, decide } from "../src/decide.js";
import type { Session, SessionStatus } from "../src/session.js";

const MARGIN = 300;
const T = { lockDeadline: 1_000, fillDeadline: 1_300, dstExpiry: 2_800, srcExpiry: 13_600 };

function session(status: SessionStatus, acceptFallback = false): Session {
  const intent: Intent = {
    version: INTENT_VERSION,
    route: { srcChainId: 8453n, srcEscrow: zeroAddress, dstChainId: 1990n, dstExecutor: zeroAddress, filler: zeroAddress, fillerPayout: zeroAddress },
    source: { depositor: zeroAddress, token: zeroAddress, amountIn: 1n, refundTo: zeroAddress, maxRefundTip: 0n },
    destination: { token: zeroAddress, amountOut: 1n, gasDrop: 0n, gasDropTo: zeroAddress, claimantGas: 0n, claimant: zeroAddress, fallbackRecipient: zeroAddress },
    action: { kind: ActionKind.Arrive, recipient: zeroAddress, name: "", adapter: zeroAddress, dataHash: zeroHash, gasLimit: 0n },
    timing: {
      validAfter: 0n,
      lockDeadline: BigInt(T.lockDeadline),
      fillDeadline: BigInt(T.fillDeadline),
      dstExpiry: BigInt(T.dstExpiry),
      srcExpiry: BigInt(T.srcExpiry),
    },
    hashlock: zeroHash,
    salt: zeroHash,
  };
  return {
    version: 1, id: zeroHash, intent, secret: zeroHash, claimKey: zeroHash, actionData: "0x", signature: null,
    acceptFallback, status, claimTx: null, revealAttempts: [], outcome: null, createdAt: 0, updatedAt: 0,
  };
}

function view(overrides: Partial<ChainView>): ChainView {
  return {
    baseTime: 500,
    qieTime: 500,
    source: "locked",
    destination: "filled",
    destinationConsistent: true,
    preview: { outcome: "executed", payee: zeroAddress },
    ...overrides,
  };
}

describe("decide: the depositor's safety rules", () => {
  it("is done once the destination settles or the source is refunded", () => {
    expect(decide(session("revealing"), view({ destination: "settled" }), MARGIN)).toEqual({ action: "done", result: "settled" });
    expect(decide(session("submitted"), view({ source: "refunded", destination: "none" }), MARGIN)).toEqual({ action: "done", result: "refunded" });
  });

  it("halts whenever QIE endpoints disagree, even when a reveal would otherwise be safe", () => {
    expect(decide(session("submitted"), view({ destinationConsistent: false }), MARGIN).action).toBe("halt");
    expect(decide(session("revealing"), view({ destinationConsistent: false }), MARGIN).action).toBe("halt");
  });

  it("signs, submits or waits before the lock lands", () => {
    const none = view({ source: "none", destination: "none", preview: null });
    expect(decide(session("prepared"), none, MARGIN).action).toBe("sign");
    expect(decide(session("signed"), none, MARGIN).action).toBe("submit");
    expect(decide(session("submitted"), none, MARGIN).action).toBe("wait");
  });

  it("treats an authorization that expired unlocked as done: nothing moved", () => {
    expect(decide(session("signed"), view({ source: "none", destination: "none", baseTime: T.lockDeadline }), MARGIN)).toEqual({
      action: "done",
      result: "expired",
    });
  });

  it("waits for the fill, then unwinds through the source refund if none arrives", () => {
    expect(decide(session("submitted"), view({ destination: "none", preview: null }), MARGIN).action).toBe("wait");
    const late = view({ destination: "none", preview: null, qieTime: T.fillDeadline + 1 });
    expect(decide(session("submitted"), late, MARGIN)).toEqual(
      expect.objectContaining({ action: "awaitRefund", refundableAt: T.srcExpiry }),
    );
    expect(decide(session("submitted"), { ...late, baseTime: T.srcExpiry }, MARGIN).action).toBe("refund");
  });

  it("reveals only against a consistent fill, before the margin, with an executing preview", () => {
    expect(decide(session("submitted"), view({}), MARGIN).action).toBe("reveal");
    expect(decide(session("submitted"), view({ qieTime: T.dstExpiry - MARGIN }), MARGIN).action).toBe("reveal");
    expect(decide(session("submitted"), view({ qieTime: T.dstExpiry - MARGIN + 1 }), MARGIN).action).toBe("awaitRefund");
  });

  it("never reveals without a preview", () => {
    expect(decide(session("submitted"), view({ preview: null }), MARGIN).action).toBe("wait");
  });

  it("reveals a previewed fallback only when the depositor accepted execute-or-deliver", () => {
    const fallback = view({ preview: { outcome: "recipientChanged", payee: zeroAddress } });
    expect(decide(session("submitted", false), fallback, MARGIN).action).toBe("awaitRefund");
    expect(decide(session("submitted", true), fallback, MARGIN).action).toBe("reveal");
  });

  it("keeps retrying a claim that may already be public, even inside the margin, until the window closes", () => {
    expect(decide(session("revealing"), view({ qieTime: T.dstExpiry - 1 }), MARGIN).action).toBe("retryClaim");
    expect(decide(session("revealing"), view({ qieTime: T.dstExpiry }), MARGIN).action).toBe("retryClaim");
    expect(decide(session("revealing"), view({ qieTime: T.dstExpiry + 1 }), MARGIN).action).toBe("awaitRefund");
  });

  it("claims urgently when the source was redeemed without its own reveal (the secret leaked)", () => {
    expect(decide(session("submitted"), view({ source: "claimed", qieTime: T.dstExpiry - 10 }), MARGIN).action).toBe(
      "retryClaim",
    );
    expect(decide(session("submitted"), view({ source: "claimed", destination: "none", preview: null }), MARGIN).action).toBe(
      "wait",
    );
  });

  it("unwinds an expired fill through the source refund", () => {
    const expired = view({ destination: "expired", preview: null, qieTime: T.dstExpiry + 1 });
    expect(decide(session("submitted"), expired, MARGIN).action).toBe("awaitRefund");
    expect(decide(session("submitted"), { ...expired, baseTime: T.srcExpiry }, MARGIN).action).toBe("refund");
  });
});
