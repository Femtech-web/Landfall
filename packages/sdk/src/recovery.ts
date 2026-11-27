import { ActionKind, hashSecret, intentId } from "@landfall/protocol";
import { type Hex, keccak256 } from "viem";
import { privateKeyToAddress } from "viem/accounts";

import { fromJson, toJson } from "./codec.js";
import type { Session } from "./session.js";

/**
 * A recovery file holds everything needed to finish or unwind an intent without Landfall's frontend, relayer or
 * filler: the intent, the secret and the claim key. It is verified on import, so a corrupted or tampered file is
 * rejected rather than used.
 */
export interface RecoveryFile {
  format: "landfall.recovery";
  version: 1;
  session: Session;
}

export class RecoveryError extends Error {
  override readonly name = "RecoveryError";
}

export function exportRecovery(session: Session): string {
  verifySession(session);
  const file: RecoveryFile = { format: "landfall.recovery", version: 1, session };
  return toJson(file);
}

export function importRecovery(text: string): Session {
  let file: RecoveryFile;
  try {
    file = fromJson<RecoveryFile>(text);
  } catch {
    throw new RecoveryError("not a Landfall recovery file");
  }
  if (file?.format !== "landfall.recovery" || file.version !== 1 || !file.session) {
    throw new RecoveryError("not a Landfall recovery file");
  }
  verifySession(file.session);
  return file.session;
}

/** A session is internally consistent iff its id, hashlock and claimant all follow from its own contents. */
export function verifySession(session: Session): void {
  if (intentId(session.intent) !== session.id) throw new RecoveryError("intent does not match its id");
  if (hashSecret(session.secret) !== session.intent.hashlock) {
    throw new RecoveryError("secret does not match the intent's hashlock");
  }
  const claimant = privateKeyToAddress(session.claimKey as Hex);
  if (claimant.toLowerCase() !== session.intent.destination.claimant.toLowerCase()) {
    throw new RecoveryError("claim key does not match the intent's claimant");
  }
  if (session.intent.action.kind === ActionKind.Action && keccak256(session.actionData) !== session.intent.action.dataHash) {
    throw new RecoveryError("action data does not match the intent");
  }
}
