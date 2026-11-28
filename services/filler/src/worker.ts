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
      log,
    });
    this.api = createApi(this.engine, config, (env.ALLOWED_ORIGINS ?? "*").split(","), log);
    this.tickMs = Number(env.TICK_MS ?? 3_000);
  }

  override async fetch(request: Request): Promise<Response> {
    await this.keepTicking();
    return this.api.fetch(request);
  }

  async keepTicking(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + this.tickMs);
  }

  override async alarm(): Promise<void> {
    try {
      // The alarm keeps the market reading warm, so requests rarely wait for a refresh.
      await Promise.all([this.engine.tick(), this.market.read().catch(() => undefined)]);
    } finally {
      await this.ctx.storage.setAlarm(Date.now() + this.tickMs);
    }
  }
}

const node = (env: Env) => env.FILLER.get(env.FILLER.idFromName(`filler-${env.NETWORK}`));

export default {
  fetch: (request, env) => node(env).fetch(request),
  async scheduled(_controller, env) {
    await node(env).keepTicking();
  },
} satisfies ExportedHandler<Env>;
