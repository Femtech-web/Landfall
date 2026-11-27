import type { Intent } from "@landfall/protocol";
import { type QuoteRequest, fromJson, toJson } from "@landfall/sdk";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Hex } from "viem";

import type { NetworkConfig } from "./config.js";
import type { Engine, Logger } from "./engine.js";
import { Rejected } from "./policy.js";

/** The public HTTP API the SDK's HttpRelayer and the web app talk to. Bigints travel as {"$bigint": "..."}. */
export function createApi(engine: Engine, config: NetworkConfig, allowedOrigins: string[] = ["*"], log?: Logger) {
  const app = new Hono();
  // Hono matches array entries literally, so a wildcard must be passed as the string "*".
  app.use("/v1/*", cors({ origin: allowedOrigins.includes("*") ? "*" : allowedOrigins }));

  const json = (body: unknown, status = 200) =>
    new Response(toJson(body), { status, headers: { "content-type": "application/json" } });

  app.onError((error, c) => {
    if (error instanceof Rejected) return json({ error: error.message }, 422);
    log?.("api.error", { path: c.req.path, error: String(error).split("\n")[0] });
    return json({ error: "internal error" }, 500);
  });

  app.get("/v1/health", async () => json(await engine.health()));

  app.get("/v1/config", () =>
    json({
      network: config.network,
      source: { chainId: config.source.chainId, escrow: config.source.escrow, usdc: config.source.usdc },
      destination: {
        chainId: config.destination.chainId,
        executor: config.destination.executor,
        qusdc: config.destination.qusdc,
        adapters: config.destination.adapters,
      },
      policy: config.policy,
      filler: engine.accounts.filler,
    }),
  );

  app.post("/v1/quote", async (c) => json(await engine.quote(fromJson<QuoteRequest>(await c.req.text()))));

  app.get("/v1/economics", async () => json(await engine.economics()));

  app.post("/v1/intents", async (c) => {
    const body = fromJson<{ intent: Intent; signature: Hex; actionData?: Hex }>(await c.req.text());
    const record = await engine.accept(body.intent, body.signature, body.actionData ?? "0x");
    return json({ id: record.id, status: record.status, lockTx: record.lockTx }, 202);
  });

  app.get("/v1/intents/:id", async (c) => {
    const status = await engine.status(c.req.param("id") as Hex);
    if (!status) return json({ error: "unknown intent" }, 404);
    const { record, onchain } = status;
    return json({
      id: record.id,
      status: record.status,
      lockTx: record.lockTx,
      fillTx: record.fillTx,
      settleTx: record.settleTx,
      redeemTx: record.redeemTx,
      refundTxs: record.refundTxs,
      onchain,
    });
  });

  return app;
}
