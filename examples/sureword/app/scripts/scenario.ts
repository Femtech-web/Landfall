/**
 * Runs one Sureword commitment end to end between two labelled wallets, through the app's own library code, and
 * records every transaction to examples/sureword/docs/results/<stamp>-<network>-<outcome>.json.
 *   pnpm scenario --network testnet|mainnet --outcome kept|missed|rejected [--amount 1] [--backing 5000] [--review 60] [--pay 60]
 *   pnpm scenario --network testnet --fund 0.1 [--only sureword-freelancer]   (QIE for gas from the deployer)
 * Keys come from the repository's .secrets/{sureword-client,sureword-freelancer,deployer}.json and are never printed.
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { type Address, type Hex, type WalletClient, createWalletClient, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { surewordAbi } from "../src/lib/abi.js";
import { ensureAllowance, readAccount, readRecord, readState, reader, send, qieTransport } from "../src/lib/chain.js";
import { type Commitment, commitmentId, commitmentTypedData, hashText } from "../src/lib/commitment.js";
import { NETWORKS, type NetworkKey } from "../src/lib/config.js";
import { money } from "../src/lib/format.js";

const { values } = parseArgs({
  options: {
    network: { type: "string", default: "testnet" },
    outcome: { type: "string", default: "kept" },
    amount: { type: "string", default: "1" },
    backing: { type: "string", default: "5000" },
    review: { type: "string", default: "60" },
    pay: { type: "string", default: "60" },
    fund: { type: "string" },
    only: { type: "string" },
  },
});

const root = resolve(import.meta.dirname, "../../../..");
const network = NETWORKS[values.network as NetworkKey];
if (!network?.deployment) throw new Error(`Sureword is not deployed on ${values.network}`);
const deployment = network.deployment;
const key = (role: string) => JSON.parse(readFileSync(join(root, ".secrets", `${role}.json`), "utf8")) as { address: Address; privateKey: Hex };
const walletOf = (role: string) => createWalletClient({ account: privateKeyToAccount(key(role).privateKey), chain: network.chain, transport: qieTransport(network) });

const steps: Record<string, unknown>[] = [];
const started = Date.now();

/** Waits for a transaction already sent and records what it cost, from the receipt and the transaction itself. */
async function record(label: string, by: string, hash: Hex) {
  const client = reader(network);
  const [receipt, tx] = await Promise.all([client.waitForTransactionReceipt({ hash }), client.getTransaction({ hash })]);
  const block = await client.getBlock({ blockNumber: receipt.blockNumber });
  // QIE's receipts omit effectiveGasPrice for legacy transactions; the transaction's own price is what was paid.
  const gasPrice = receipt.effectiveGasPrice ?? tx.gasPrice ?? 0n;
  const step = { label, by, tx: hash, block: Number(receipt.blockNumber), at: new Date(Number(block.timestamp) * 1000).toISOString(), status: receipt.status, gasUsed: Number(receipt.gasUsed), gasPriceGwei: Number(gasPrice) / 1e9, feeQie: Number(receipt.gasUsed * gasPrice) / 1e18, type: tx.type };
  steps.push(step);
  console.log(`  ${label.padEnd(34)} ${hash}  block ${step.block}  ${step.feeQie.toFixed(7)} QIE`);
}

async function step(label: string, by: string, wallet: WalletClient, fn: () => Promise<Hex | null>) {
  const hash = await fn();
  if (hash) await record(label, by, hash);
}

const call = (wallet: WalletClient, functionName: string, args: readonly unknown[]) =>
  send(network, wallet, { address: deployment.sureword, abi: surewordAbi, functionName, args });

async function chainNow() {
  return Number((await reader(network).getBlock({ blockTag: "latest" })).timestamp);
}

async function waitUntil(seconds: number, why: string) {
  for (;;) {
    const now = await chainNow();
    if (now > seconds) return;
    console.log(`  waiting ${seconds - now + 1}s: ${why}`);
    await new Promise((r) => setTimeout(r, Math.min(15, seconds - now + 2) * 1000));
  }
}

async function snapshot(who: Record<string, Address>) {
  const out: Record<string, unknown> = {};
  for (const [role, address] of Object.entries(who)) {
    const a = await readAccount(network, address);
    out[role] = { address, qie: Number(a.qie) / 1e18, token: money(a.token, 6), reserve: money(a.reserve, 6), allocated: money(a.allocated, 6) };
  }
  return out;
}

if (values.fund) {
  const deployer = walletOf("deployer");
  for (const role of values.only ? [values.only] : ["sureword-client", "sureword-freelancer"]) {
    const hash = await deployer.sendTransaction({ to: key(role).address, value: parseEther(values.fund), type: "legacy", gas: 21_000n });
    await record(`QIE for gas → ${role}`, "deployer", hash);
  }
  process.exit(0);
}

const client = walletOf("sureword-client");
const freelancer = walletOf("sureword-freelancer");
const parties = { client: client.account.address, freelancer: freelancer.account.address };
const amount = BigInt(Math.round(Number(values.amount) * 1e6));
const backingBps = Number(values.backing);
const backing = (amount * BigInt(backingBps)) / 10_000n;
const outcome = values.outcome as "kept" | "missed" | "rejected";

console.log(`Sureword ${network.label} ${deployment.sureword}: ${outcome}, ${money(amount)} backed ${backingBps / 100}%`);
const before = await snapshot(parties);

const reserve = (await readAccount(network, parties.client)).reserve;
if (reserve < backing) {
  const top = backing - reserve;
  await step("client approves the deposit", "client", client, () => ensureAllowance(network, client, top));
  await step("client adds to reserve", "client", client, () => call(client, "depositFor", [parties.client, top]));
}

const terms = `Sureword ${outcome} scenario, ${new Date().toISOString()}: a one-page brief, delivered as a PDF.`;
const c: Commitment = {
  promisor: parties.client,
  beneficiary: parties.freelancer,
  beneficiaryName: "",
  amount,
  backingBps,
  deliverBy: BigInt((await chainNow()) + 600),
  rejectWindow: Number(values.review),
  payWindow: Number(values.pay),
  termsHash: hashText(terms),
  salt: BigInt(Date.now()),
};
const id = commitmentId(network.chain.id, deployment.sureword, c);
const typed = commitmentTypedData(network.chain.id, deployment.sureword, c);
const [sigClient, sigFreelancer] = await Promise.all([client.signTypedData({ account: client.account, ...typed }), freelancer.signTypedData({ account: freelancer.account, ...typed })]);
const onchainId = await reader(network).readContract({ address: deployment.sureword, abi: surewordAbi, functionName: "commitmentId", args: [c] });
if (onchainId !== id) throw new Error(`the app's id ${id} differs from the contract's ${onchainId}`);
console.log(`  commitment ${id} (the app's id matches the contract's)`);

await step("freelancer opens (both signed)", "freelancer", freelancer, () => call(freelancer, "open", [c, sigClient, sigFreelancer]));
await step("freelancer marks delivered", "freelancer", freelancer, () => call(freelancer, "markDelivered", [id, hashText("brief-v1.pdf")]));

if (outcome === "rejected") {
  await step("client rejects within the window", "client", client, () => call(client, "reject", [id, hashText("The brief covers the wrong product line.")]));
} else if (outcome === "kept") {
  await step("client approves the payment", "client", client, () => ensureAllowance(network, client, amount));
  await step("client pays in full", "client", client, () => call(client, "pay", [id, amount]));
} else {
  const s = (await readState(network, id))!;
  await waitUntil(Number(s.deliveredAt) + s.rejectWindow + s.payWindow, "the review and payment windows");
  await step("freelancer settles the miss", "freelancer", freelancer, () => call(freelancer, "settle", [id]));
  const owed = amount - (await readState(network, id))!.paid;
  if (owed > 0n) {
    const wallet = (await readAccount(network, parties.client)).token;
    if (wallet < owed) await step("client withdraws free reserve to pay", "client", client, () => call(client, "withdraw", [owed - wallet]));
    await step("client approves the remainder", "client", client, () => ensureAllowance(network, client, owed));
    await step("client pays the remainder late", "client", client, () => call(client, "pay", [id, owed]));
  }
}

const final = (await readState(network, id))!;
const result = {
  network: network.key,
  sureword: deployment.sureword,
  outcome,
  commitment: { id, ...c, amount: c.amount.toString(), deliverBy: Number(c.deliverBy), salt: c.salt.toString(), terms },
  final: { status: final.status, late: final.late, paid: money(final.paid, 6), backingHeld: money(final.backing, 6) },
  record: Object.fromEntries(Object.entries(await readRecord(network, parties.client)).map(([k, v]) => [k, typeof v === "bigint" ? money(v, 6) : v])),
  balances: { before, after: await snapshot(parties) },
  steps,
  totalFeeQie: steps.reduce((s, x) => s + (x.feeQie as number), 0),
  seconds: Math.round((Date.now() - started) / 1000),
};
const dir = join(root, "examples/sureword/docs/results");
mkdirSync(dir, { recursive: true });
const file = join(dir, `${new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "T")}Z-${network.key}-${outcome}.json`);
writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
console.log(`  final: ${final.status}${final.late ? " (late)" : ""}; record ${JSON.stringify(result.record)}`);
console.log(`  saved ${file.slice(root.length + 1)}`);
