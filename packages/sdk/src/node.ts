import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Hex } from "viem";

import { fromJson, toJson } from "./codec.js";
import type { Session } from "./session.js";
import type { SessionStore } from "./store.js";

/** File-backed sessions for the recovery CLI and services. Writes are atomic (temp file + rename) and owner-only. */
export class FileStore implements SessionStore {
  constructor(private readonly dir: string) {}

  async get(id: Hex): Promise<Session | null> {
    try {
      return fromJson<Session>(await readFile(this.path(id), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async put(session: Session): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const target = this.path(session.id);
    const temp = `${target}.${process.pid}.tmp`;
    await writeFile(temp, toJson(session), { mode: 0o600 });
    await rename(temp, target);
  }

  async list(): Promise<Session[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch {
      return [];
    }
    const sessions = await Promise.all(
      names.filter((n) => n.endsWith(".json")).map(async (n) => fromJson<Session>(await readFile(join(this.dir, n), "utf8"))),
    );
    return sessions;
  }

  async remove(id: Hex): Promise<void> {
    await rm(this.path(id), { force: true });
  }

  private path(id: Hex): string {
    return join(this.dir, `${id.toLowerCase()}.json`);
  }
}
