import { join, resolve } from "node:path";

import { serve } from "@hono/node-server";

import { createApi } from "./api.js";
import { connect } from "./chains.js";
import { Engine } from "./engine.js";
import { pricedSourceChains } from "./config.js";
import { LiveMarket } from "./market.js";
import { loadDepartNetwork, loadKeys, loadNetwork, sqliteFile } from "./node.js";
import { Store } from "./store.js";

const network = process.env.NETWORK;
if (network !== "testnet" && network !== "mainnet") throw new Error("set NETWORK=testnet or NETWORK=mainnet");

const root = resolve(import.meta.dirname, "../../..");
const direction = process.env.DIRECTION === "depart" ? "depart" : "arrive";
const config = direction === "depart" ? loadDepartNetwork(root, network) : loadNetwork(root, network);
const store = new Store(sqliteFile(join(import.meta.dirname, "..", "data", `${network}${direction === "depart" ? "-depart" : ""}.sqlite`)));
const log = (event: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), network, event, ...data }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));

const engine = new Engine({ config, store, clients: connect(config, loadKeys(root, direction)), market: new LiveMarket({ log, sourceChains: pricedSourceChains(config), serveStaleMs: 5 * 60_000 }), log });
const port = Number(process.env.PORT ?? 8787);
const origins = (process.env.ALLOWED_ORIGINS ?? "*").split(",");

serve({ fetch: createApi(engine, config, origins, log).fetch, port });
log("service.started", { port, filler: engine.accounts.filler, operator: engine.accounts.operator });

const interval = Number(process.env.TICK_MS ?? 3_000);
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await engine.tick();
  } finally {
    running = false;
  }
}, interval);
