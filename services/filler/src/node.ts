import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Hex } from "viem";

import { type Deployments, type Keys, type NetworkConfig, networkConfig } from "./config.js";
import type { Sql } from "./store.js";

/** Reads deployments/<network>/{source,destination}.json, written by scripts/deploy/deploy.sh. */
export function loadNetwork(root: string, network: "testnet" | "mainnet"): NetworkConfig {
  const read = (leg: string) => JSON.parse(readFileSync(join(root, "deployments", network, `${leg}.json`), "utf8"));
  return networkConfig(network, { source: read("source"), destination: read("destination") } as Deployments, process.env);
}

/** Reads the filler and operator keys from .secrets/ (scripts/keys/generate.sh). Never logged. */
export function loadKeys(root: string): Keys {
  const key = (role: string) => JSON.parse(readFileSync(join(root, ".secrets", `${role}.json`), "utf8")).privateKey as Hex;
  return { filler: key("filler"), operator: key("operator") };
}

/** A node:sqlite database file (or ":memory:") as the store's SQL driver. */
export function sqliteFile(path: string): Sql {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  return {
    run: (query, ...params) => Number(db.prepare(query).run(...params).changes),
    all: <T>(query: string, ...params: (string | number)[]) => db.prepare(query).all(...params) as T[],
  };
}
