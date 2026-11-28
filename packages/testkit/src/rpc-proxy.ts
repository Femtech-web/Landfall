import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";

import { keccak256 } from "viem";

/**
 * A JSON-RPC proxy in front of a local chain that can misbehave on demand, standing in for an unreliable or hostile
 * endpoint. It records every request body so tests can prove the secret never left the client early.
 *
 *   pass        forward everything
 *   down        answer 503, as an unreachable endpoint would
 *   blackhole   accept eth_sendRawTransaction with a plausible hash but never forward it
 *   lie         answer a configured eth_call with fabricated return data
 *   hang        accept every request and never answer, as a public RPC sometimes does for a given client
 *
 * Independently of the mode, `fillTransaction: "intrinsic"` answers eth_fillTransaction the way QIE nodes do: with
 * a gas limit covering only the intrinsic cost, as if the call were never executed. `estimateScale` scales every
 * eth_estimateGas answer, to emulate estimates with too little headroom. `legacyReceipts` drops effectiveGasPrice
 * from receipts, as QIE mainnet nodes do for legacy transactions. `l1Fee` adds an OP-stack L1 data fee (wei) to every
 * receipt, as Base's nodes report it.
 */
export type ProxyMode = "pass" | "down" | "blackhole" | "lie" | "hang";

export interface RpcProxy {
  url: string;
  mode: ProxyMode;
  /** For "lie": the call to intercept (by target and 4-byte selector) and the data to return instead. */
  lie: { to: string; selector: string; result: string } | null;
  fillTransaction: "intrinsic" | null;
  estimateScale: number | null;
  legacyReceipts: boolean;
  l1Fee: bigint | null;
  readonly bodies: string[];
  close(): Promise<void>;
}

export async function startProxy(upstream: string): Promise<RpcProxy> {
  const state: RpcProxy = {
    url: "",
    mode: "pass",
    lie: null,
    fillTransaction: null,
    estimateScale: null,
    legacyReceipts: false,
    l1Fee: null,
    bodies: [],
    close: async () => {},
  };

  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString("utf8");
    state.bodies.push(body);

    if (state.mode === "down") {
      res.writeHead(503).end("unavailable");
      return;
    }
    if (state.mode === "hang") return;
    const payload = JSON.parse(body);
    if (state.fillTransaction === "intrinsic" && !Array.isArray(payload) && payload.method === "eth_fillTransaction") {
      respond(res, { jsonrpc: "2.0", id: payload.id, result: await intrinsicFill(upstream, payload.params[0]) });
      return;
    }
    if (state.estimateScale !== null && !Array.isArray(payload) && payload.method === "eth_estimateGas") {
      const upstreamResponse = (await (await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body })).json()) as { result?: string };
      const scaled = upstreamResponse.result ? `0x${Math.floor(Number(BigInt(upstreamResponse.result)) * state.estimateScale).toString(16)}` : undefined;
      respond(res, scaled ? { ...upstreamResponse, result: scaled } : upstreamResponse);
      return;
    }
    const calls = Array.isArray(payload) ? payload : [payload];
    const local = calls.map((call) => intercept(state, call));
    if (local.every((r) => r !== null)) {
      respond(res, Array.isArray(payload) ? local : local[0]);
      return;
    }
    const upstreamResponse = await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body });
    const text = await upstreamResponse.text();
    const rewritten = state.l1Fee !== null ? withL1Fee(calls, text, state.l1Fee) : text;
    res.writeHead(upstreamResponse.status, { "content-type": "application/json" }).end(state.legacyReceipts ? withoutEffectiveGasPrice(calls, rewritten) : rewritten);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  state.url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  state.close = () =>
    new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return state;
}

function intercept(state: RpcProxy, call: { id: unknown; method: string; params?: any[] }) {
  if (state.mode === "blackhole" && call.method === "eth_sendRawTransaction") {
    return { jsonrpc: "2.0", id: call.id, result: keccak256(call.params![0]) };
  }
  if (state.mode === "lie" && state.lie && call.method === "eth_call") {
    const tx = call.params![0] as { to?: string; data?: string; input?: string };
    const data = tx.data ?? tx.input ?? "";
    if (tx.to?.toLowerCase() === state.lie.to.toLowerCase() && data.startsWith(state.lie.selector)) {
      return { jsonrpc: "2.0", id: call.id, result: state.lie.result };
    }
  }
  return null;
}

async function intrinsicFill(upstream: string, tx: { from: string; to?: string; data?: string; input?: string; value?: string }) {
  const call = async (method: string, params: unknown[]) =>
    ((await (await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as { result: string }).result;
  const input = tx.data ?? tx.input ?? "0x";
  const bytes = (input.length - 2) / 2;
  const zeros = (input.slice(2).match(/(..)/g) ?? []).filter((b) => b === "00").length;
  const intrinsic = 21_000 + zeros * 4 + (bytes - zeros) * 16;
  const [nonce, gasPrice, chainId] = await Promise.all([call("eth_getTransactionCount", [tx.from, "pending"]), call("eth_gasPrice", []), call("eth_chainId", [])]);
  return {
    raw: "0x",
    tx: { type: "0x0", chainId, nonce, from: tx.from, to: tx.to, value: tx.value ?? "0x0", input, gas: `0x${intrinsic.toString(16)}`, gasPrice },
  };
}

function withoutEffectiveGasPrice(calls: { id: unknown; method: string }[], text: string): string {
  const receipts = new Set(calls.filter((c) => c.method === "eth_getTransactionReceipt").map((c) => c.id));
  if (receipts.size === 0) return text;
  const parsed = JSON.parse(text);
  for (const r of Array.isArray(parsed) ? parsed : [parsed]) if (receipts.has(r.id) && r.result) delete r.result.effectiveGasPrice;
  return JSON.stringify(parsed);
}

function withL1Fee(calls: { id: unknown; method: string }[], text: string, fee: bigint): string {
  const receipts = new Set(calls.filter((c) => c.method === "eth_getTransactionReceipt").map((c) => c.id));
  if (receipts.size === 0) return text;
  const parsed = JSON.parse(text);
  for (const r of Array.isArray(parsed) ? parsed : [parsed]) if (receipts.has(r.id) && r.result) r.result.l1Fee = `0x${fee.toString(16)}`;
  return JSON.stringify(parsed);
}

function respond(res: ServerResponse, body: unknown) {
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
}
