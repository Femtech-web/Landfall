import type { Intent } from "@landfall/protocol";
import { type QuoteCosts, fromJson, toJson } from "@landfall/sdk";
import type { Hex } from "viem";

import type { Market } from "./market.js";

/**
 * received   validated and accepted; the Base lock is being submitted
 * locked     the Base lock is confirmed
 * filled     the QIE fill is confirmed
 * settled    the depositor's claim settled on QIE (the secret is public)
 * redeemed   the filler redeemed the Base lock with the secret
 * expired    unwound: the fill and/or the lock were refunded after their windows
 * rejected   the lock could not be submitted (the authorization expired or was cancelled)
 */
export type IntentStatus = "received" | "locked" | "filled" | "settled" | "redeemed" | "expired" | "rejected";

/** One transaction the filler paid for, as its receipt reports it; the economics ledger's actual costs come from these. */
export interface Spend {
  purpose: "lock" | "fill" | "redeem" | "fillRefund" | "lockRefund" | "claimResubmission";
  chain: "source" | "destination";
  /** The source chain's id, for a source transaction (absent in records from before multiple sources: Base). */
  chainId?: number;
  tx: Hex;
  /** False for a transaction that was mined but reverted: its gas is still spent. */
  ok: boolean;
  gasUsed: bigint;
  gasPrice: bigint;
  /** Base's L1 data fee (OP Stack receipts); zero on QIE. */
  l1Fee: bigint;
  /** Native value sent with it: a fill's gas drop plus the claim key's grant. */
  value: bigint;
  at: number;
}

export interface IntentRecord {
  id: Hex;
  intent: Intent;
  signature: Hex;
  actionData: Hex;
  status: IntentStatus;
  lockTx: Hex | null;
  fillTx: Hex | null;
  settleTx: Hex | null;
  redeemTx: Hex | null;
  refundTxs: Hex[];
  secret: Hex | null;
  error: string | null;
  /** The fee, itemized as it was re-priced on acceptance, and the market it was priced from. */
  quoted?: QuoteCosts;
  pricesAt?: Omit<Market, "at" | "degraded">;
  spend?: Spend[];
  createdAt: number;
  updatedAt: number;
}

const OPEN: IntentStatus[] = ["received", "locked", "filled", "settled"];

/** The SQL the store needs, so the same store runs on node:sqlite and on a Durable Object's SQLite storage. */
export interface Sql {
  /** Runs a statement and returns the number of rows it wrote. */
  run(query: string, ...params: (string | number)[]): number;
  all<T>(query: string, ...params: (string | number)[]): T[];
}

export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS intents (id TEXT PRIMARY KEY, status TEXT NOT NULL, record TEXT NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS intents_status ON intents (status)",
  "CREATE TABLE IF NOT EXISTS cursors (name TEXT PRIMARY KEY, block TEXT NOT NULL)",
];

/** Durable service state in SQLite: one row per intent plus block cursors for the event scanners. */
export class Store {
  constructor(private readonly sql: Sql) {
    for (const statement of SCHEMA) sql.run(statement);
  }

  insert(record: IntentRecord): boolean {
    return this.sql.run("INSERT OR IGNORE INTO intents (id, status, record, updated_at) VALUES (?, ?, ?, ?)", record.id.toLowerCase(), record.status, toJson(record), record.updatedAt) === 1;
  }

  get(id: Hex): IntentRecord | null {
    const [row] = this.sql.all<{ record: string }>("SELECT record FROM intents WHERE id = ?", id.toLowerCase());
    return row ? fromJson<IntentRecord>(row.record) : null;
  }

  update(id: Hex, patch: Partial<IntentRecord>, now: number): IntentRecord {
    const current = this.get(id);
    if (!current) throw new Error(`unknown intent ${id}`);
    const next = { ...current, ...patch, updatedAt: now };
    this.sql.run("UPDATE intents SET status = ?, record = ?, updated_at = ? WHERE id = ?", next.status, toJson(next), now, id.toLowerCase());
    return next;
  }

  open(): IntentRecord[] {
    const placeholders = OPEN.map(() => "?").join(",");
    return this.sql.all<{ record: string }>(`SELECT record FROM intents WHERE status IN (${placeholders}) ORDER BY updated_at`, ...OPEN).map((r) => fromJson<IntentRecord>(r.record));
  }

  all(): IntentRecord[] {
    return this.sql.all<{ record: string }>("SELECT record FROM intents ORDER BY updated_at").map((r) => fromJson<IntentRecord>(r.record));
  }

  cursor(name: string, fallback: bigint): bigint {
    const [row] = this.sql.all<{ block: string }>("SELECT block FROM cursors WHERE name = ?", name);
    return row ? BigInt(row.block) : fallback;
  }

  setCursor(name: string, block: bigint): void {
    this.sql.run("INSERT INTO cursors (name, block) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET block = excluded.block", name, block.toString());
  }
}
