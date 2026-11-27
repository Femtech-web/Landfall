import type { Hex } from "viem";

import { fromJson, toJson } from "./codec.js";
import type { Session } from "./session.js";

/**
 * Durable storage for sessions. A session is written before the depositor signs and before every transition that
 * matters for safety (most importantly before a claim is broadcast), so a closed tab or a crash never loses the
 * secret, and never forgets that it may already be public.
 */
export interface SessionStore {
  get(id: Hex): Promise<Session | null>;
  put(session: Session): Promise<void>;
  list(): Promise<Session[]>;
  remove(id: Hex): Promise<void>;
}

export class MemoryStore implements SessionStore {
  private readonly sessions = new Map<string, string>();

  async get(id: Hex): Promise<Session | null> {
    const raw = this.sessions.get(id.toLowerCase());
    return raw ? fromJson<Session>(raw) : null;
  }

  async put(session: Session): Promise<void> {
    this.sessions.set(session.id.toLowerCase(), toJson(session));
  }

  async list(): Promise<Session[]> {
    return [...this.sessions.values()].map((raw) => fromJson<Session>(raw));
  }

  async remove(id: Hex): Promise<void> {
    this.sessions.delete(id.toLowerCase());
  }
}

/** The subset of the Web Storage API the browser store needs (`window.localStorage` satisfies it). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

const PREFIX = "landfall.session.";

export class WebStorageStore implements SessionStore {
  constructor(private readonly storage: KeyValueStorage) {}

  async get(id: Hex): Promise<Session | null> {
    const raw = this.storage.getItem(PREFIX + id.toLowerCase());
    return raw ? fromJson<Session>(raw) : null;
  }

  async put(session: Session): Promise<void> {
    // A failed write (quota, private mode) must stop the flow before signing or revealing, so let it throw.
    this.storage.setItem(PREFIX + session.id.toLowerCase(), toJson(session));
  }

  async list(): Promise<Session[]> {
    const sessions: Session[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (key?.startsWith(PREFIX)) {
        const raw = this.storage.getItem(key);
        if (raw) sessions.push(fromJson<Session>(raw));
      }
    }
    return sessions;
  }

  async remove(id: Hex): Promise<void> {
    this.storage.removeItem(PREFIX + id.toLowerCase());
  }
}
