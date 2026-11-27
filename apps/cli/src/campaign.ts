import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sourceEscrowAbi } from "@landfall/protocol";
import { HttpRelayer, LandfallClient, MemoryStore, type Session, exportRecovery, importRecovery, toJson } from "@landfall/sdk";
import { FileStore } from "@landfall/sdk/node";
import { type Hex, createPublicClient, createWalletClient, erc20Abi, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

import { type Network, ROOT, sourceTransport } from "./networks.js";
import { type SendOptions, actionFor, clientFor, finish } from "./run.js";

interface ScenarioResult {
  scenario: string;
  purpose: string;
  id: Hex;
  expected: string;
  observed: string;
  pass: boolean;
  secondsSignedToSettled: number | null;
  marks: { at: number; event: string }[];
  secretSeenOnlyInClaim: boolean;
  txs: Record<string, unknown>;
}

const key = (role: string) => JSON.parse(readFileSync(join(ROOT, ".secrets", `${role}.json`), "utf8")).privateKey as Hex;

/** Every outgoing HTTP body, so the campaign can show where each intent's secret travelled on live public RPCs. */
const bodies: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  if (init?.body && typeof init.body === "string") bodies.push(init.body);
  return realFetch(input, init);
}) as typeof fetch;

function secretOnlyInClaim(secret: Hex): boolean {
  const needle = secret.slice(2).toLowerCase();
  return bodies.filter((b) => b.toLowerCase().includes(needle)).every((b) => b.includes("eth_sendRawTransaction"));
}

async function relayerRecord(network: Network, id: Hex) {
  const response = await realFetch(`${network.relayerUrl}/v1/intents/${id}`);
  return response.ok ? response.json() : {};
}

export async function runCampaign(network: Network, home: string, amount = parseUnits("1", 6)): Promise<void> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15) + "Z";
  const out = join(ROOT, "docs", "results", "testnet", stamp);
  mkdirSync(out, { recursive: true });
  const tester = privateKeyToAccount(key("tester"));
  const results: ScenarioResult[] = [];
  const store = new FileStore(join(home, "campaign", stamp));
  const pending = new Set<string>();
  // Written after every scenario, so an interrupted campaign still leaves its completed results on the record.
  const save = (extra: Record<string, unknown> = {}) => {
    const summary = { stamp, network: network.label, relayer: network.relayerUrl, deployments: { escrow: network.source.escrow, executor: network.qie.executor }, ...extra, results };
    writeFileSync(join(out, "campaign.json"), toJson(summary));
    writeFileSync(join(out, "README.md"), markdown(network, stamp, results, [...pending]));
  };
  // Node exits quietly when its event loop drains under an unresolved promise; name what was still running.
  process.once("beforeExit", () => {
    if (pending.size === 0) return;
    save({ interrupted: [...pending] });
    console.log(`\nexited with scenarios still pending: ${[...pending].join(", ")} · partial record in docs/results/testnet/${stamp}/`);
  });

  const record = async (
    scenario: string,
    purpose: string,
    expected: string,
    run: () => Promise<{ session: Session; marks: ScenarioResult["marks"]; observed: string }>,
  ) => {
    process.stdout.write(`• ${scenario} … `);
    pending.add(scenario);
    try {
      const { session, marks, observed } = await run();
      const signed = marks.find((m) => m.event === "signed")?.at;
      const settled = marks.find((m) => m.event === "done:settled")?.at;
      const result: ScenarioResult = {
        scenario,
        purpose,
        id: session.id,
        expected,
        observed,
        pass: observed === expected,
        secondsSignedToSettled: signed && settled ? Math.round((settled - signed) / 100) / 10 : null,
        marks,
        secretSeenOnlyInClaim: secretOnlyInClaim(session.secret),
        txs: await relayerRecord(network, session.id),
      };
      results.push(result);
      console.log(`${result.pass && result.secretSeenOnlyInClaim ? "PASS" : "FAIL"} (${observed}${result.secondsSignedToSettled ? `, ${result.secondsSignedToSettled}s` : ""})`);
    } catch (error) {
      console.log(`ERROR ${(error as Error).message}`);
      results.push({ scenario, purpose, id: "0x", expected, observed: `error: ${(error as Error).message}`, pass: false, secondsSignedToSettled: null, marks: [], secretSeenOnlyInClaim: true, txs: {} });
    }
    pending.delete(scenario);
    save();
  };

  const prepareSigned = async (client: LandfallClient, options: Omit<SendOptions, "recoveryDir">) => {
    const marks: ScenarioResult["marks"] = [{ at: Date.now(), event: "start" }];
    const session = await client.prepare({
      depositor: tester.address,
      amountIn: options.amount,
      action: actionFor(network, { ...options, recoveryDir: home }, tester.address),
      fallbackRecipient: tester.address,
      acceptFallback: options.acceptFallback,
    });
    await client.attachSignature(session.id, await tester.signTypedData(client.authorization(session)));
    marks.push({ at: Date.now(), event: "signed" });
    return { session: await client.load(session.id), marks };
  };

  const standard = (options: Omit<SendOptions, "recoveryDir">) => async () => {
    const client = clientFor(network, store);
    const { session, marks } = await prepareSigned(client, options);
    await client.submit(session.id);
    marks.push({ at: Date.now(), event: "submitted" });
    const result = await finish(client, session.id, 600, marks);
    const observed = result.decision.action === "done" ? `${result.decision.result}:${result.session.outcome ?? "-"}` : result.decision.action;
    return { session, marks, observed };
  };

  console.log(`Landfall testnet campaign ${stamp}\n${network.label}\n`);

  await record("arrive", "Arrive: USDC on Base Sepolia becomes tQUSDC plus QIE gas, one signature, no ETH", "settled:executed",
    standard({ kind: "arrive", amount, acceptFallback: false }));
  await record("pay-free-name", "Pay a QIE ID held by the free-ID registry (bola.qie)", "settled:executed",
    standard({ kind: "pay", name: "bola.qie", amount, acceptFallback: false }));
  await record("pay-paid-name", "Pay a QIE ID held by the paid-ID registry (ada.qie)", "settled:executed",
    standard({ kind: "pay", name: "ada.qie", amount, acceptFallback: false }));
  await record("action-merchant", "Complete an application action (pay a merchant invoice)", "settled:executed",
    standard({ kind: "action", adapter: "TestMerchantAdapter", invoice: "INV-0001", amount, acceptFallback: false }));
  await record("action-fails-delivers", "The application refuses after reveal: execute or deliver sends tQUSDC to the fallback", "settled:actionFailed",
    standard({ kind: "action", adapter: "TestRejectingAdapter", amount, acceptFallback: true }));

  await record("browser-restart", "Sign, close the client, reopen from saved storage, finish", "settled:executed", async () => {
    const first = clientFor(network, store);
    const { session, marks } = await prepareSigned(first, { kind: "arrive", amount, acceptFallback: false });
    await first.submit(session.id);
    marks.push({ at: Date.now(), event: "restarted" });
    const reopened = clientFor(network, new FileStore(join(home, "campaign", stamp)));
    const result = await finish(reopened, session.id, 600, marks);
    return { session, marks, observed: result.decision.action === "done" ? `${result.decision.result}:${result.session.outcome}` : result.decision.action };
  });

  await record("device-change", "Export the recovery file, import it into a fresh device store, finish there", "settled:executed", async () => {
    const phone = clientFor(network, new MemoryStore());
    const { session, marks } = await prepareSigned(phone, { kind: "arrive", amount, acceptFallback: false });
    await phone.submit(session.id);
    const file = exportRecovery(await phone.load(session.id));
    const laptopStore = new FileStore(mkdtempSync(join(tmpdir(), "landfall-device-")));
    await laptopStore.put(importRecovery(file));
    marks.push({ at: Date.now(), event: "imported" });
    const result = await finish(clientFor(network, laptopStore), session.id, 600, marks);
    return { session, marks, observed: result.decision.action === "done" ? `${result.decision.result}:${result.session.outcome}` : result.decision.action };
  });

  await record("endpoint-down", "With one QIE endpoint unreachable the client waits and reveals nothing; it settles once both answer", "settled:executed", async () => {
    const degraded = clientFor(network, store, { qieRpcUrls: ["https://rpc1testnet.invalid", network.qie.rpcUrls[0]!] });
    const { session, marks } = await prepareSigned(degraded, { kind: "arrive", amount, acceptFallback: false });
    await degraded.submit(session.id);
    for (let i = 0; i < 3; i++) {
      const step = await degraded.step(session.id);
      marks.push({ at: Date.now(), event: `degraded:${step.decision.action}` });
      if (step.session.status === "revealing") throw new Error("revealed while an endpoint was down");
      await new Promise((r) => setTimeout(r, 2_000));
    }
    const result = await finish(clientFor(network, store), session.id, 600, marks);
    return { session, marks, observed: result.decision.action === "done" ? `${result.decision.result}:${result.session.outcome}` : result.decision.action };
  });

  const unwinding: Promise<void>[] = [];
  const waitRefund = (scenario: string, purpose: string, session: Session, marks: ScenarioResult["marks"]) =>
    record(scenario, purpose, "refunded:-", async () => {
      const client = clientFor(network, store);
      const deadline = Date.now() + 45 * 60_000;
      let observed = "timeout";
      while (Date.now() < deadline) {
        const step = await client.step(session.id);
        if (step.decision.action === "done") {
          marks.push({ at: Date.now(), event: `done:${step.decision.result}` });
          observed = `${step.decision.result}:-`;
          break;
        }
        await new Promise((r) => setTimeout(r, 15_000));
      }
      return { session, marks, observed };
    });

  {
    const client = clientFor(network, store);
    const { session, marks } = await prepareSigned(client, { kind: "action", adapter: "TestRejectingAdapter", amount, acceptFallback: false });
    await client.submit(session.id);
    const step = await finish(client, session.id, 120, marks);
    marks.push({ at: Date.now(), event: `declined:${step.decision.action}` });
    unwinding.push(waitRefund("declined-preview", "Preview shows the action would fail; the depositor never reveals; both legs unwind and the keeper refunds the lock", session, marks));
  }

  {
    // The filler never learns about this intent (it is locked directly, bypassing the relayer), so it is never filled.
    const operator = privateKeyToAccount(key("operator"));
    const client = new LandfallClient({ ...clientConfig(network), relayer: new HttpRelayer(network.relayerUrl), store });
    const { session, marks } = await prepareSigned(client, { kind: "arrive", amount, acceptFallback: false });
    const wallet = createWalletClient({ account: operator, chain: baseSepolia, transport: sourceTransport(network) });
    const hash = await wallet.writeContract({ address: network.source.escrow, abi: sourceEscrowAbi, functionName: "lock", args: [session.intent, session.signature!] });
    await createPublicClient({ chain: baseSepolia, transport: sourceTransport(network) }).waitForTransactionReceipt({ hash });
    marks.push({ at: Date.now(), event: "lockedWithoutRelayer" });
    unwinding.push(
      record("no-fill-refund", "No filler ever fills: the depositor never reveals, and anyone refunds the lock after expiry (here: the CLI's refund, paid by the operator)", "refunded:-", async () => {
        const deadline = Date.now() + 45 * 60_000;
        while (Math.floor(Date.now() / 1000) < Number(session.intent.timing.srcExpiry) + 5 && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 15_000));
        }
        const refund = await wallet.writeContract({ address: network.source.escrow, abi: sourceEscrowAbi, functionName: "refund", args: [session.id] });
        await createPublicClient({ chain: baseSepolia, transport: sourceTransport(network) }).waitForTransactionReceipt({ hash: refund });
        marks.push({ at: Date.now(), event: "refundedByThirdParty" });
        const step = await client.step(session.id);
        return { session, marks, observed: step.decision.action === "done" ? `${step.decision.result}:-` : step.decision.action };
      }),
    );
  }

  console.log("\nwaiting for the two unwinding scenarios (real expiry windows, about 31 minutes)…");
  await Promise.all(unwinding);

  const usdc = await createPublicClient({ transport: sourceTransport(network) }).readContract({
    address: network.usdcDomain.verifyingContract, abi: erc20Abi, functionName: "balanceOf", args: [tester.address],
  });
  save({ testerUsdcAfter: usdc });
  console.log(`\n${results.filter((r) => r.pass && r.secretSeenOnlyInClaim).length}/${results.length} passed · recorded in docs/results/testnet/${stamp}/`);
}

function clientConfig(network: Network) {
  return {
    endpoints: {
      source: { chainId: network.source.chainId, rpcUrls: network.source.rpcUrls, escrow: network.source.escrow },
      qie: { chainId: network.qie.chainId, rpcUrls: network.qie.rpcUrls, executor: network.qie.executor },
    },
    usdcDomain: network.usdcDomain,
    qusdc: network.qusdc,
    qieIds: network.qieIds,
  };
}

function markdown(network: Network, stamp: string, results: ScenarioResult[], pending: string[] = []): string {
  const link = (tx: unknown, explorer: string) => (typeof tx === "string" ? `[${tx.slice(0, 10)}…](${explorer}/tx/${tx})` : "–");
  const rows = results.map((r) => {
    const t = r.txs as { lockTx?: string; fillTx?: string; settleTx?: string; redeemTx?: string; refundTxs?: string[] };
    return `| ${r.scenario} | ${r.pass && r.secretSeenOnlyInClaim ? "PASS" : "FAIL"} | ${r.observed} | ${r.secondsSignedToSettled ?? "–"} | ${r.secretSeenOnlyInClaim ? "yes" : "**no**"} | ${link(t.lockTx, network.source.explorer)} | ${link(t.fillTx, network.qie.explorer)} | ${link(t.settleTx, network.qie.explorer)} | ${link(t.redeemTx, network.source.explorer)} |`;
  });
  return `# Testnet campaign ${stamp}

**Label: testnet.** ${network.label}. Test tokens only: Circle's test USDC on Base Sepolia, and Landfall's testnet-only tQUSDC, test QIE ID registries and test applications on QIE testnet. These results say nothing about QUSDC, QIE ID or Imole on mainnet, which are covered by the fork suites and the mainnet runs.

The depositor (tester \`${"0x95a1…907D"}\`) holds no ETH on Base Sepolia: every intent is one signature.

| Scenario | Result | Observed | Signed → settled (s) | Secret only in own claim | Base lock | QIE fill | QIE settlement | Base redemption |
|---|---|---|---|---|---|---|---|---|
${rows.join("\n")}

${results.map((r) => `- **${r.scenario}:** ${r.purpose}. Expected \`${r.expected}\`, observed \`${r.observed}\`.`).join("\n")}

${pending.length ? `**Still running when this record was written:** ${pending.join(", ")}.\n\n` : ""}Relayer: ${network.relayerUrl}

Reproduce: start the filler (\`NETWORK=testnet pnpm --filter @landfall/filler start\`) and run \`pnpm --filter @landfall/cli landfall campaign --network testnet\`.
`;
}
