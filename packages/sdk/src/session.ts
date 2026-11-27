import type { Intent } from "@landfall/protocol";
import type { Hex } from "viem";

import type { QuoteCosts } from "./relayer.js";

/**
 * Where a depositor's intent stands, from the depositor's side.
 *
 * prepared   secret and claim key generated and persisted; nothing signed yet
 * signed     the depositor signed the USDC authorization
 * submitted  handed to a relayer for the Base lock
 * revealing  a claim carrying the secret has been broadcast at least once; from here the secret may be public,
 *            so the claim is retried until it settles or the claim window closes
 * settled    the QIE claim is confirmed (executed, or delivered to the fallback)
 * refunded   the Base lock was refunded
 * expired    the authorization expired before any lock; nothing ever moved
 */
export type SessionStatus = "prepared" | "signed" | "submitted" | "revealing" | "settled" | "refunded" | "expired";

export type SettlementOutcome = "executed" | "recipientChanged" | "nameNotResolved" | "actionFailed";

export interface RevealAttempt {
  at: number;
  txHash: Hex;
}

export interface Session {
  version: 1;
  id: Hex;
  intent: Intent;
  /** Never leaves the device except inside the depositor's own claim transaction. */
  secret: Hex;
  /** The ephemeral key the filler funds with claim gas; it can only submit the intent's fixed claim. */
  claimKey: Hex;
  /** Adapter call data for Action intents ("0x" otherwise); the intent commits to its keccak256. */
  actionData: Hex;
  signature: Hex | null;
  /** Whether the depositor accepts delivery to the fallback ("execute or deliver") or only execution. */
  acceptFallback: boolean;
  status: SessionStatus;
  /** The signed claim, kept so a retry rebroadcasts the identical transaction. Contains the secret. */
  claimTx: Hex | null;
  revealAttempts: RevealAttempt[];
  outcome: SettlementOutcome | null;
  /** The filler's itemized fee for this intent, when it itemized one, and the prices it was computed at. */
  costs?: QuoteCosts;
  prices?: { ethUsd: number; qieUsd: number; at: number; degraded?: string[] };
  createdAt: number;
  updatedAt: number;
}

export const OUTCOME_BY_INDEX: Record<number, SettlementOutcome> = {
  1: "executed",
  2: "recipientChanged",
  3: "nameNotResolved",
  4: "actionFailed",
};
