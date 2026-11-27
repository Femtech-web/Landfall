import { ActionKind, INTENT_VERSION, type Intent, generateSecret, hashSecret, intentId } from "@landfall/protocol";
import { keccak256, zeroAddress, zeroHash } from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { describe, expect, it } from "vitest";

import { fromJson, toJson } from "../src/codec.js";
import { RecoveryError, exportRecovery, importRecovery } from "../src/recovery.js";
import type { Session } from "../src/session.js";
import { type KeyValueStorage, WebStorageStore } from "../src/store.js";

function makeSession(): Session {
  const secret = generateSecret();
  const claimKey = generatePrivateKey();
  const intent: Intent = {
    version: INTENT_VERSION,
    route: { srcChainId: 8453n, srcEscrow: zeroAddress, dstChainId: 1990n, dstExecutor: zeroAddress, filler: zeroAddress, fillerPayout: zeroAddress },
    source: { depositor: zeroAddress, token: zeroAddress, amountIn: 1_000_000n, refundTo: zeroAddress, maxRefundTip: 0n },
    destination: {
      token: zeroAddress,
      amountOut: 995_000n,
      gasDrop: 50_000_000_000_000_000n,
      gasDropTo: zeroAddress,
      claimantGas: 3_000_000_000_000_000n,
      claimant: privateKeyToAddress(claimKey),
      fallbackRecipient: zeroAddress,
    },
    action: { kind: ActionKind.Action, recipient: zeroAddress, name: "", adapter: zeroAddress, dataHash: keccak256("0x01"), gasLimit: 400_000n },
    timing: { validAfter: 0n, lockDeadline: 1n, fillDeadline: 2n, dstExpiry: 3n, srcExpiry: 4n },
    hashlock: hashSecret(secret),
    salt: zeroHash,
  };
  return {
    version: 1, id: intentId(intent), intent, secret, claimKey, actionData: "0x01", signature: null, acceptFallback: false,
    status: "signed", claimTx: null, revealAttempts: [], outcome: null, createdAt: 0, updatedAt: 0,
  };
}

describe("recovery file", () => {
  it("round-trips a session losslessly, including wei amounts above 2^53", () => {
    const session = makeSession();
    const restored = importRecovery(exportRecovery(session));
    expect(restored).toEqual(session);
    expect(restored.intent.destination.gasDrop).toBe(50_000_000_000_000_000n);
  });

  it.each([
    ["a changed intent field", (s: Session) => { s.intent.destination.amountOut = 1n; }, /id/],
    ["a different secret", (s: Session) => { s.secret = generateSecret(); }, /hashlock/],
    ["a different claim key", (s: Session) => { s.claimKey = generatePrivateKey(); }, /claimant/],
    ["altered action data", (s: Session) => { s.actionData = "0x02"; }, /action data/],
  ])("rejects %s", (_label, tamper, message) => {
    const file = fromJson<{ session: Session }>(exportRecovery(makeSession()));
    tamper(file.session);
    expect(() => importRecovery(toJson(file))).toThrow(message);
  });

  it("rejects anything that is not a recovery file", () => {
    expect(() => importRecovery("{}")).toThrow(RecoveryError);
    expect(() => importRecovery("not json")).toThrow(RecoveryError);
  });
});

class MapStorage implements KeyValueStorage {
  readonly map = new Map<string, string>();
  failWrites = false;
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("QuotaExceededError");
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  get length() {
    return this.map.size;
  }
}

describe("browser storage", () => {
  it("survives a page refresh: a new store over the same storage sees the session", async () => {
    const storage = new MapStorage();
    const session = makeSession();
    await new WebStorageStore(storage).put(session);
    expect(await new WebStorageStore(storage).get(session.id)).toEqual(session);
    expect(await new WebStorageStore(storage).list()).toHaveLength(1);
  });

  it("surfaces a failed write instead of continuing without a durable secret", async () => {
    const storage = new MapStorage();
    storage.failWrites = true;
    await expect(new WebStorageStore(storage).put(makeSession())).rejects.toThrow(/Quota/);
  });
});
