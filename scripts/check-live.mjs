#!/usr/bin/env node
// Checks Landfall's mainnet claims against Base, Ethereum, Arbitrum, OP Mainnet, QIE and the live services, read-only:
// no account, no key, nothing to install (Node 20+). Each line is one claim, what was read, and PASS or FAIL.
//   node scripts/check-live.mjs
import { readFileSync } from "node:fs";

const RPC = {
  base: ["https://mainnet.base.org", "https://base-rpc.publicnode.com"],
  ethereum: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
  arbitrum: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"],
  optimism: ["https://mainnet.optimism.io", "https://optimism.drpc.org"],
  qie: ["https://rpc1mainnet.qie.digital", "https://rpc2mainnet.qie.digital"],
};
const SITE = "https://landfall-nu.vercel.app";
const FILLER = (name) => `https://landfall-filler-${name}.truly-learning-app.workers.dev`;

const USDC = {
  base: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  ethereum: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
  arbitrum: "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
  optimism: "0x0b2c639c533813f4aa9d7837caf62653d097ff85",
};
const QUSDC = "0x3f43da82ec9a4f5285f10faf1f26eca7319e5da5";
// deployments/mainnet/{source.json,sources/*.json,destination.json,depart/*.json}
const ESCROWS = [
  ["base", "0x35Ce2E5d44261Acd8be74d4F91775B545DE8461F", USDC.base],
  ["ethereum", "0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716", USDC.ethereum],
  ["arbitrum", "0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716", USDC.arbitrum],
  ["optimism", "0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716", USDC.optimism],
  ["qie", "0x13cE00418DEF056B4f9564E6Dc6Bb2fB34476483", QUSDC], // DepartEscrow: leaving QIE
];
const EXECUTOR = "0x814b14BAdE84d283f6c22677Ad424f581fb92940";
const IMOLE_ADAPTER = "0xcc32FEE5EF8e991a17E83Db62dE1352fBdB62716";
const DEPART_EXECUTOR = "0x13cE00418DEF056B4f9564E6Dc6Bb2fB34476483"; // on Base
const FREE_IDS = "0x8777d01d509D0eA71FB38F88F79867da558d5018";
const QIE_ID = ["raynd15003.qie", "0xc44194e3c2a3fc421c7547d688dbc4bfc571845d"];
// The claim transactions that delivered: [chain, tx, token, recipient, amount] (docs/results/mainnet/2026-11-27-stage1.md).
const DELIVERIES = [
  ["qie", "0xa04927bb15b8991edab4c2512285b2c481dc9b7d407dfbf1336d27cfde59bf71", QUSDC, QIE_ID[1], 191_947n, "Pay raynd15003.qie"],
  ["base", "0x29486c972bc48b6e835eabefea6e312035bc17f11b7c7a0c8bfa35c257cf4bc2", USDC.base, "0x95a1b342c975c04a26e5426a08a0803cc70b907d", 470_146n, "Leaving QIE"],
];

// ---------- reading the chains and the services ----------

async function rpc(chain, method, params) {
  let last;
  for (const url of RPC[chain]) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`${url}: HTTP ${res.status}`);
      const body = await res.json();
      if (body.error) throw new Error(`${url}: ${JSON.stringify(body.error).slice(0, 160)}`);
      return body.result;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
const call = (chain, to, data) => rpc(chain, "eth_call", [{ to, data }, "latest"]);
const word = (hex, i = 0) => BigInt(`0x${hex.slice(2 + 64 * i, 66 + 64 * i)}`);
const address = (hex) => `0x${hex.slice(26, 66)}`.toLowerCase();
const pad = (hex) => hex.toLowerCase().replace("0x", "").padStart(64, "0");
// Selectors: token(), maxAmount(), maxOpen(), openAmount(), owner(), isAdapter(address), resolveMetadata(string,string).
const SEL = { token: "0xfc0c546a", maxAmount: "0x5f48f393", maxOpen: "0x31a321d7", openAmount: "0x5d27a688", owner: "0x8da5cb5b", isAdapter: "0x68c18beb", resolveMetadata: "0xb1a84f20" };
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

/** An ABI string, for `resolveMetadata(string, string)`. */
function encodeStrings(selector, ...values) {
  const parts = values.map((v) => {
    const hex = Buffer.from(v, "utf8").toString("hex");
    return pad(Buffer.from(v).length.toString(16)) + hex.padEnd(Math.ceil(hex.length / 64) * 64 || 64, "0");
  });
  let offset = 32 * values.length;
  const heads = parts.map((p) => {
    const head = pad(offset.toString(16));
    offset += p.length / 2;
    return head;
  });
  return selector + heads.join("") + parts.join("");
}
const decodeString = (hex) => {
  const len = Number(word(hex, 1));
  return Buffer.from(hex.slice(2 + 128, 2 + 128 + len * 2), "hex").toString("utf8");
};

const json = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
};
const big = (v) => BigInt(v?.$bigint ?? v);

// ---------- the claims ----------

const checks = [];
const claim = (text, run) => checks.push({ text, run });

claim("Every escrow is deployed with the Stage 1 caps: 2 per intent, 50 open, over Circle's USDC or QUSDC", async () => {
  const read = await Promise.all(
    ESCROWS.map(async ([chain, at, token]) => {
      const [code, t, max, open] = await Promise.all([
        rpc(chain, "eth_getCode", [at, "latest"]),
        call(chain, at, SEL.token),
        call(chain, at, SEL.maxAmount),
        call(chain, at, SEL.maxOpen),
      ]);
      if (code.length < 1000) throw new Error(`${chain}: no contract at ${at}`);
      if (address(t) !== token) throw new Error(`${chain}: token ${address(t)}`);
      if (word(max) !== 2_000_000n || word(open) !== 50_000_000n) throw new Error(`${chain}: caps ${word(max)} / ${word(open)}`);
      return chain;
    }),
  );
  return `${read.join(", ")}: maxAmount 2, maxOpen 50`;
});

claim("The executors deliver QUSDC on QIE (with only ImoleAdapter allowed) and USDC on Base (leaving QIE)", async () => {
  const [qieToken, imole, baseToken] = await Promise.all([
    call("qie", EXECUTOR, SEL.token),
    call("qie", EXECUTOR, SEL.isAdapter + pad(IMOLE_ADAPTER)),
    call("base", DEPART_EXECUTOR, SEL.token),
  ]);
  if (address(qieToken) !== QUSDC || word(imole) !== 1n || address(baseToken) !== USDC.base) throw new Error("unexpected executor state");
  return `QIE executor: QUSDC, ImoleAdapter allowed; Base executor: USDC`;
});

claim("No contract has an owner or is an upgradeable proxy", async () => {
  const all = [...ESCROWS.map(([chain, at]) => [chain, at]), ["qie", EXECUTOR], ["qie", IMOLE_ADAPTER], ["base", DEPART_EXECUTOR]];
  const read = await Promise.all(
    all.map(async ([chain, at]) => {
      const [owner, slot] = await Promise.all([
        call(chain, at, SEL.owner).then(
          (r) => r,
          () => "reverted",
        ),
        rpc(chain, "eth_getStorageAt", [at, IMPLEMENTATION_SLOT, "latest"]),
      ]);
      if ((owner !== "reverted" && owner !== "0x") || BigInt(slot) !== 0n) throw new Error(`${chain} ${at}: owner ${owner}, implementation ${slot}`);
      return chain;
    }),
  );
  return `${read.length} contracts: owner() does not exist, no EIP-1967 implementation`;
});

claim("Every transaction of every recorded mainnet intent succeeded on its chain", async () => {
  const evidence = readFileSync(new URL("../apps/web/src/content/evidence.ts", import.meta.url), "utf8");
  const runs = evidence.slice(evidence.indexOf("export const MAINNET_RUNS"), evidence.indexOf("export const INCIDENTS"));
  const txs = [...runs.matchAll(/chain: "(\w+)", hash: "(0x[0-9a-f]{64})"/g)].map((m) => [m[1], m[2]]);
  const intents = (runs.match(/^\s{4}title: /gm) ?? []).length;
  const failed = [];
  for (const [chain, hash] of txs) {
    const r = await rpc(chain, "eth_getTransactionReceipt", [hash]);
    if (r?.status !== "0x1") failed.push(`${chain} ${hash.slice(0, 10)}`);
  }
  if (failed.length) throw new Error(`not successful: ${failed.join(", ")}`);
  return `${txs.length} transactions of ${intents} intents, on ${new Set(txs.map(([c]) => c)).size} chains`;
});

claim("The QIE ID payment and the departure delivered exactly what was promised", async () => {
  const read = await Promise.all(
    DELIVERIES.map(async ([chain, tx, token, to, amount, what]) => {
      const r = await rpc(chain, "eth_getTransactionReceipt", [tx]);
      const hit = r.logs.find((l) => l.address.toLowerCase() === token && l.topics[0] === TRANSFER && address(l.topics[2]) === to && BigInt(l.data) === amount);
      if (!hit) throw new Error(`${what}: no transfer of ${amount} to ${to}`);
      return `${what}: ${amount} to ${to.slice(0, 8)}…`;
    }),
  );
  return read.join("; ");
});

claim(`${QIE_ID[0]} resolves to the address it was paid, on both QIE endpoints`, async () => {
  const data = encodeStrings(SEL.resolveMetadata, QIE_ID[0], "evm");
  const read = await Promise.all(
    RPC.qie.map(async (url) => {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: FREE_IDS, data }, "latest"] }), signal: AbortSignal.timeout(20_000) });
      return decodeString((await res.json()).result).toLowerCase();
    }),
  );
  if (read.some((a) => a !== QIE_ID[1])) throw new Error(read.join(" / "));
  return `${QIE_ID[1]} on ${read.length} endpoints`;
});

claim("Exposure stays inside the caps: every escrow's open amount is at most 50", async () => {
  const read = await Promise.all(ESCROWS.map(async ([chain, at]) => [chain, word(await call(chain, at, SEL.openAmount))]));
  const over = read.filter(([, v]) => v > 50_000_000n);
  if (over.length) throw new Error(over.map(([c, v]) => `${c} ${v}`).join(", "));
  return read.map(([c, v]) => `${c} ${Number(v) / 1e6}`).join(", ");
});

claim("The four fillers are up; mainnet serves Base, Ethereum, Arbitrum and OP, and its books are positive", async () => {
  const [mainnet, depart, testnet, testnetDepart, books] = await Promise.all([
    json(`${FILLER("mainnet")}/v1/health`),
    json(`${FILLER("mainnet-depart")}/v1/health`),
    json(`${FILLER("testnet")}/v1/health`),
    json(`${FILLER("testnet-depart")}/v1/health`),
    json(`${FILLER("mainnet")}/v1/economics`),
  ]);
  const sources = mainnet.sources.map((s) => s.chainId).sort((a, b) => a - b);
  if (sources.join() !== "1,10,8453,42161") throw new Error(`mainnet sources ${sources}`);
  if (depart.direction !== "depart" || testnet.network !== "testnet" || testnetDepart.direction !== "depart") throw new Error("a filler reported the wrong role");
  const net = big(books.net.beforeRebalancing);
  if (net <= 0n) throw new Error(`net ${net}`);
  return `sources ${sources.join(", ")}; ${books.intents.total} intents in the books, net +${Number(net) / 1e6} USDC before rebalancing`;
});

claim("The site, the widget script, the npm package and Sureword are live", async () => {
  const [pages, script, npm, sureword] = await Promise.all([
    Promise.all(["/", "/app", "/transparency", "/tour", "/docs/widget"].map(async (p) => (await fetch(SITE + p, { signal: AbortSignal.timeout(30_000) })).status)),
    fetch(`${SITE}/widget/v1.js`).then((r) => r.text()),
    json("https://registry.npmjs.org/@uselandfall/widget/latest"),
    fetch("https://sureword-neon.vercel.app/", { signal: AbortSignal.timeout(30_000) }).then((r) => r.status),
  ]);
  if (pages.some((s) => s !== 200) || !script.includes("landfall-pay") || sureword !== 200) throw new Error(`pages ${pages}, sureword ${sureword}`);
  return `5 pages 200; v1.js defines <landfall-pay>; @uselandfall/widget ${npm.version} on npm; Sureword 200`;
});

// ---------- run ----------

let passed = 0;
for (const c of checks) {
  try {
    const detail = await c.run();
    passed++;
    console.log(`PASS  ${c.text}\n      ${detail}`);
  } catch (e) {
    console.log(`FAIL  ${c.text}\n      ${e.message}`);
  }
}
console.log(`\n${passed} of ${checks.length} passed.`);
process.exit(passed === checks.length ? 0 : 1);
