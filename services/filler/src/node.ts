import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Hex } from "viem";

import { type Deployments, type Keys, type NetworkConfig, departConfig, networkConfig } from "./config.js";
import type { Sql } from "./store.js";

/** Reads deployments/<network>/{source,destination}.json and sources/*.json, written by scripts/deploy/deploy.sh. */
export function loadNetwork(root: string, network: "testnet" | "mainnet"): NetworkConfig {
  return networkConfig(network, readDeployments(root, network), process.env);
}

export function readDeployments(root: string, network: "testnet" | "mainnet"): Deployments {
  const dir = join(root, "deployments", network);
  const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const extra = existsSync(join(dir, "sources")) ? readdirSync(join(dir, "sources")).filter((f) => f.endsWith(".json")).sort() : [];
  return { source: read("source.json"), sources: extra.map((f) => read(join("sources", f))), destination: read("destination.json") } as Deployments;
}

/** The reverse route's configuration, from deployments/<network>/depart/{source,destination}.json. */
export function loadDepartNetwork(root: string, network: "testnet" | "mainnet"): NetworkConfig {
  const read = (leg: string) => JSON.parse(readFileSync(join(root, "deployments", network, "depart", `${leg}.json`), "utf8"));
  return departConfig(network, { source: read("source"), destination: read("destination") } as Deployments, process.env);
}

/**
 * Reads the filler and operator keys from .secrets/ (scripts/keys/generate.sh). Never logged. The reverse route has
 * its own operator, so the two fillers never share a nonce on any chain.
 */
export function loadKeys(root: string, direction: "arrive" | "depart" = "arrive"): Keys {
  const key = (role: string) => JSON.parse(readFileSync(join(root, ".secrets", `${role}.json`), "utf8")).privateKey as Hex;
  return { filler: key("filler"), operator: key(direction === "depart" ? "depart-operator" : "operator") };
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
