import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { HttpRelayer, LandfallClient, type SessionStore, type StepResult, exportRecovery } from "@landfall/sdk";
import { type Address, type Hex, createPublicClient, createWalletClient, defineChain, encodeAbiParameters, keccak256, stringToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { type Network, sourceTransport } from "./networks.js";

export function clientFor(network: Network, store: SessionStore, overrides: { qieRpcUrls?: string[]; maxFlatFee?: bigint } = {}): LandfallClient {
  return new LandfallClient({
    ...(overrides.maxFlatFee !== undefined ? { maxFlatFee: overrides.maxFlatFee } : {}),
    ...(network.direction ? { direction: network.direction } : {}),
    endpoints: {
      source: { chainId: network.source.chainId, rpcUrls: network.source.rpcUrls, escrow: network.source.escrow },
      qie: { chainId: network.qie.chainId, rpcUrls: overrides.qieRpcUrls ?? network.qie.rpcUrls, executor: network.qie.executor },
    },
    usdcDomain: network.usdcDomain,
    qusdc: network.qusdc,
    qieIds: network.qieIds,
    relayer: new HttpRelayer(network.relayerUrl),
    store,
  });
}

export interface SendOptions {
  kind: "arrive" | "pay" | "action";
  amount: bigint;
  to?: Address;
  name?: string;
  adapter?: string;
  invoice?: string;
  planId?: string;
  fallback?: Address;
  acceptFallback: boolean;
  /** Have QIE delivered for gas; the SDK defaults to true for Arrive, false otherwise. */
  gasDrop?: boolean;
  /** Accept a fee up to this many USDC base units (the SDK's default ceiling is 0.05 USDC or 1%). */
  maxFee?: bigint;
  recoveryDir: string;
}

export interface Timeline {
  id: Hex;
  marks: { at: number; event: string }[];
  result: StepResult;
}

/** Step until the intent ends, or until it can only wait for a refund window. Records when each decision appeared. */
export async function finish(client: LandfallClient, id: Hex, maxSeconds = 600, marks: Timeline["marks"] = []): Promise<StepResult> {
  const deadline = Date.now() + maxSeconds * 1000;
  let last = "";
  for (;;) {
    const result = await client.step(id);
    const label = result.decision.action === "done" ? `done:${result.decision.result}` : result.decision.action;
    if (label !== last) {
      marks.push({ at: Date.now(), event: label });
      last = label;
    }
    if (result.decision.action === "done" || result.decision.action === "halt" || result.decision.action === "awaitRefund") return result;
    if (Date.now() > deadline) return result;
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

export function actionFor(network: Network, options: SendOptions, depositor: Address) {
  if (options.kind === "arrive") return { kind: "arrive" as const, recipient: options.to ?? depositor };
  if (options.kind === "pay") return { kind: "pay" as const, name: options.name ?? "bola.qie" };
  const adapter = network.adapters.find((a) => a.name === (options.adapter ?? network.adapters[0]!.name));
  if (!adapter) throw new Error(`unknown adapter; available: ${network.adapters.map((a) => a.name).join(", ")}`);
  // Each adapter defines its own call data: Imole takes abi.encode(uint256 planId); the sandbox merchant a bytes32 invoice.
  const data =
    adapter.name === "ImoleAdapter"
      ? encodeAbiParameters([{ type: "uint256" }], [BigInt(options.planId ?? (() => { throw new Error("--plan-id is required for ImoleAdapter"); })())])
      : encodeAbiParameters([{ type: "bytes32" }], [keccak256(stringToHex(options.invoice ?? "landfall-invoice"))]);
  return { kind: "action" as const, adapter: adapter.address, data, gasLimit: 250_000n };
}

/** Prepare, sign with the depositor's key, save a recovery file, submit, and step until done. */
export async function sendIntent(network: Network, store: SessionStore, key: Hex, options: SendOptions): Promise<Timeline> {
  const depositor = privateKeyToAccount(key);
  const client = clientFor(network, store, options.maxFee !== undefined ? { maxFlatFee: options.maxFee } : {});
  const marks: Timeline["marks"] = [{ at: Date.now(), event: "start" }];
  const session = await client.prepare({
    depositor: depositor.address,
    amountIn: options.amount,
    action: actionFor(network, options, depositor.address),
    fallbackRecipient: options.fallback ?? depositor.address,
    acceptFallback: options.acceptFallback,
    ...(options.gasDrop !== undefined ? { gasDrop: options.gasDrop } : {}),
  });
  if (network.direction === "depart") {
    // QUSDC has no EIP-3009: the depositor approves and locks on QIE themselves, paying QIE gas.
    const chain = defineChain({ id: network.source.chainId, name: "QIE", nativeCurrency: { name: "QIE", symbol: "QIE", decimals: 18 }, rpcUrls: { default: { http: network.source.rpcUrls } } });
    const wallet = createWalletClient({ account: depositor, chain, transport: sourceTransport(network) });
    const reader = createPublicClient({ chain, transport: sourceTransport(network) });
    for (const call of client.lockCalls(session)) {
      // QIE's estimates leave no headroom.
      const gas = ((await reader.estimateGas({ account: depositor.address, ...call })) * 13n) / 10n;
      const hash = await wallet.sendTransaction({ ...call, gas, type: "legacy", gasPrice: await reader.getGasPrice() });
      const receipt = await reader.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`lock transaction ${hash} reverted`);
      marks.push({ at: Date.now(), event: `qie:${hash}` });
    }
    await client.confirmLock(session.id);
    marks.push({ at: Date.now(), event: "locked" });
  } else {
    await client.attachSignature(session.id, await depositor.signTypedData(client.authorization(session)));
    marks.push({ at: Date.now(), event: "signed" });
  }
  writeFileSync(join(options.recoveryDir, `${session.id}.recovery.json`), exportRecovery(await client.load(session.id)), { mode: 0o600 });
  await client.submit(session.id);
  marks.push({ at: Date.now(), event: "submitted" });
  const result = await finish(client, session.id, 600, marks);
  return { id: session.id, marks, result };
}
