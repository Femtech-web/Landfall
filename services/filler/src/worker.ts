/**
 * The service on Cloudflare: one Durable Object per network owns the engine, its SQLite state and an alarm that ticks
 * every TICK_MS; a cron watchdog restarts the alarm if it ever stops. The engine is the same one main.ts runs on Node.
 */
import { DurableObject } from "cloudflare:workers";
import type { Hex } from "viem";

import { createApi } from "./api.js";
import { connect } from "./chains.js";
import { type Deployments, departConfig, networkConfig, pricedSourceChains } from "./config.js";
import { Engine } from "./engine.js";
import { LiveMarket } from "./market.js";
import { type Sql, Store } from "./store.js";

/** deployments/<network>/{source,destination}.json and sources/*.json, injected at build time by scripts/deploy/filler-cloudflare.sh. */
declare const __DEPLOYMENTS__: Deployments;

interface Env {
  FILLER: DurableObjectNamespace<FillerNode>;
  NETWORK: "testnet" | "mainnet";
  /** The deployed build (scripts/deploy/filler-cloudflare.sh), reported by health. */
  BUILD?: string;
  FILLER_INSTANCE?: string;
  /** "depart" runs the reverse route (QUSDC on QIE out to USDC on Base). */
  DIRECTION?: "arrive" | "depart";
  FILLER_KEY: string;
  OPERATOR_KEY: string;
  TICK_MS?: string;
  ALLOWED_ORIGINS?: string;
  [key: string]: unknown;
}

function durableSql(sql: SqlStorage): Sql {
  return {
    run(query, ...params) {
      const cursor = sql.exec(query, ...params);
      cursor.toArray();
      return cursor.rowsWritten;
    },
    all: <T>(query: string, ...params: (string | number)[]) => sql.exec(query, ...params).toArray() as T[],
  };
}

const IDLE_TICK_MS = 30_000;

export class FillerNode extends DurableObject<Env> {
  private readonly engine: Engine;
  private readonly market: LiveMarket;
  private readonly api: ReturnType<typeof createApi>;
  private readonly tickMs: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const vars = env as Record<string, string | undefined>;
    const config = env.DIRECTION === "depart" ? departConfig(env.NETWORK, __DEPLOYMENTS__, vars) : networkConfig(env.NETWORK, __DEPLOYMENTS__, vars);
    const log = (event: string, data: Record<string, unknown> = {}) =>
      console.log(JSON.stringify({ at: new Date().toISOString(), network: env.NETWORK, event, ...data }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    this.market = new LiveMarket({ log, sourceChains: pricedSourceChains(config), serveStaleMs: 5 * 60_000 });
    this.engine = new Engine({
      config,
      store: new Store(durableSql(ctx.storage.sql)),
      clients: connect(config, { filler: env.FILLER_KEY as Hex, operator: env.OPERATOR_KEY as Hex }),
      market: this.market,
      ...(env.BUILD ? { build: env.BUILD } : {}),
      log,
    });
    this.api = createApi(this.engine, config, (env.ALLOWED_ORIGINS ?? "*").split(","), log);
    this.tickMs = Number(env.TICK_MS ?? 3_000);
  }

  override async fetch(request: Request): Promise<Response> {
    await this.keepTicking();
    const response = await this.api.fetch(request);
    // A new intent wakes the loop at once, whatever pace it was idling at.
    if (request.method === "POST" && new URL(request.url).pathname === "/v1/intents" && response.ok) await this.ctx.storage.setAlarm(Date.now() + 250);
    return response;
  }

  async keepTicking(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + this.tickMs);
  }

  override async alarm(): Promise<void> {
    try {
      // The alarm keeps the market reading warm, so requests rarely wait for a refresh.
      await Promise.all([this.engine.tick(), this.market.read().catch(() => undefined)]);
    } finally {
      // Every TICK_MS while an intent is open; idle, every 30 s. Public RPC providers rate-limit the Worker's whole
      // zone, and four fillers ticking every 3 s with nothing to do got it throttled (2026-11-28).
      await this.ctx.storage.setAlarm(Date.now() + (this.engine.busy() ? this.tickMs : IDLE_TICK_MS));
    }
  }
}

// FILLER_INSTANCE moves the service to a fresh Durable Object, leaving the old one and its storage untouched.
const node = (env: Env) => env.FILLER.get(env.FILLER.idFromName(env.FILLER_INSTANCE ?? `filler-${env.NETWORK}`));

export default {
  fetch: (request, env) => node(env).fetch(request),
  async scheduled(_controller, env) {
    await node(env).keepTicking();
  },
} satisfies ExportedHandler<Env>;
