import type { Address } from "viem";

import type { Session, SettlementOutcome } from "./session.js";

export type SourceStatus = "none" | "locked" | "claimed" | "refunded";
export type DestinationStatus = "none" | "filled" | "settled" | "expired";

/** What the depositor's client observes, read from Base and from every configured QIE endpoint. */
export interface ChainView {
  /** The later of the local clock and Base's latest block time. */
  baseTime: number;
  /** The later of the local clock and QIE's latest block time. */
  qieTime: number;
  source: SourceStatus;
  destination: DestinationStatus;
  /** False when QIE endpoints disagree about the fill, or a reported fill does not match the intent. */
  destinationConsistent: boolean;
  preview: { outcome: SettlementOutcome; payee: Address } | null;
}

export type Decision =
  | { action: "sign" }
  | { action: "submit" }
  | { action: "wait"; reason: string }
  | { action: "reveal" }
  | { action: "retryClaim"; reason: string }
  | { action: "refund" }
  | { action: "awaitRefund"; reason: string; refundableAt: number }
  | { action: "halt"; reason: string }
  | { action: "done"; result: "settled" | "refunded" | "expired" };

/**
 * The depositor's safety rules, in one pure function (docs/security/settlement-guarantees.md, G5):
 *
 * 1. Never reveal unless every QIE endpoint agrees on a fill that matches the intent.
 * 2. Never reveal after `dstExpiry - revealMargin` (judged on the later of the local and QIE clocks).
 * 3. Reveal a previewed fallback only if the depositor accepted "execute or deliver".
 * 4. Once a claim may have been broadcast, or the source was redeemed (so the secret is public), retry the claim
 *    until it settles or the claim window closes, regardless of the margin: retrying can only help.
 * 5. Otherwise, unwind through the source refund from `srcExpiry`.
 */
export function decide(session: Session, view: ChainView, revealMargin: number): Decision {
  const t = session.intent.timing;
  const dstExpiry = Number(t.dstExpiry);
  const srcExpiry = Number(t.srcExpiry);

  if (view.destination === "settled") return { action: "done", result: "settled" };
  if (view.source === "refunded") return { action: "done", result: "refunded" };
  if (!view.destinationConsistent) {
    return { action: "halt", reason: "QIE endpoints disagree about the fill; refusing to act on it" };
  }

  const secretMayBePublic = session.status === "revealing" || view.source === "claimed";
  if (secretMayBePublic) {
    if (view.destination === "filled" && view.qieTime <= dstExpiry) {
      return { action: "retryClaim", reason: "the secret may be public; settle before the claim window closes" };
    }
    if (view.source === "locked") return refundOrWait(view, srcExpiry, "claim window closed");
    return { action: "wait", reason: "claim window closed after the secret became public" };
  }

  if (view.source === "none") {
    if (view.baseTime >= Number(t.lockDeadline)) return { action: "done", result: "expired" };
    if (session.status === "prepared") return { action: "sign" };
    if (session.status === "signed") return { action: "submit" };
    return { action: "wait", reason: "waiting for the Base lock" };
  }

  // The source is locked and the secret has not been revealed.
  if (view.destination === "none") {
    if (view.qieTime > Number(t.fillDeadline)) return refundOrWait(view, srcExpiry, "no fill before the fill deadline");
    return { action: "wait", reason: "waiting for the filler" };
  }
  if (view.destination === "expired") return refundOrWait(view, srcExpiry, "the fill expired unclaimed");

  if (view.qieTime > dstExpiry - revealMargin) {
    return refundOrWait(view, srcExpiry, "too close to the claim deadline to reveal safely");
  }
  if (!view.preview) return { action: "wait", reason: "no settlement preview yet" };
  if (view.preview.outcome !== "executed" && !session.acceptFallback) {
    return refundOrWait(view, srcExpiry, `the action would not execute (${view.preview.outcome}); declined`);
  }
  return { action: "reveal" };
}

function refundOrWait(view: ChainView, srcExpiry: number, reason: string): Decision {
  if (view.baseTime >= srcExpiry) return { action: "refund" };
  return { action: "awaitRefund", reason, refundableAt: srcExpiry };
}
