import type { Intent } from "@landfall/protocol";
import { fromJson, toJson } from "@landfall/sdk";
import type { Hex } from "viem";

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
