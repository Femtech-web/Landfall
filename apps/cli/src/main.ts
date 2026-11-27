#!/usr/bin/env -S npx tsx
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { sourceEscrowAbi } from "@landfall/protocol";
import { ChainReader, importRecovery } from "@landfall/sdk";
import { FileStore } from "@landfall/sdk/node";
import { type Hex, createWalletClient, encodeFunctionData, isAddress, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base, baseSepolia } from "viem/chains";

import { runCampaign } from "./campaign.js";
import { type NetworkName, ROOT, loadNetwork, sourceTransport } from "./networks.js";
import { clientFor, finish, sendIntent } from "./run.js";

const HELP = `landfall: Landfall from the command line

  landfall send     --network testnet|mainnet --kind arrive|pay|action --amount <usdc>
                    [--to <qie address>] [--name <name.qie>] [--adapter <name>] [--invoice <ref>]
                    [--key-file <depositor key json>] [--fallback <qie address>] [--accept-fallback]
                    [--gas yes|no]   deliver QIE for gas (paid in the fee); default yes for arrive, no otherwise
  landfall resume   --network <n> --id <intent id>              continue a saved session until it ends
  landfall recover  --network <n> --file <recovery.json>       finish or unwind an intent from its recovery file
  landfall locks    --network <n> --depositor <address> [--hours <lookback, default 48>] [--from-block <n>]
                                                               find a depositor's locks by address alone
  landfall refund   --network <n> --id <intent id> --payer-key-file <json>
                                                               refund an expired lock from any funded account
  landfall campaign --network testnet [--amount <usdc>]        the recorded testnet campaign (docs/results/testnet)

Sessions and recovery files are kept in ~/.landfall/<network>/ (override with LANDFALL_HOME).`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    network: { type: "string", default: "testnet" },
    kind: { type: "string" },
    amount: { type: "string" },
    to: { type: "string" },
    name: { type: "string" },
    adapter: { type: "string" },
    invoice: { type: "string" },
    "key-file": { type: "string" },
    "payer-key-file": { type: "string" },
    fallback: { type: "string" },
    "accept-fallback": { type: "boolean", default: false },
    gas: { type: "string" },
    id: { type: "string" },
    file: { type: "string" },
    depositor: { type: "string" },
    "from-block": { type: "string" },
    hours: { type: "string" },
  },
});

const command = positionals[0];
const network = loadNetwork(values.network as NetworkName);
const home = join(process.env.LANDFALL_HOME ?? join(homedir(), ".landfall"), network.name);
const store = new FileStore(join(home, "sessions"));
const keyFrom = (file: string) => JSON.parse(readFileSync(file, "utf8")).privateKey as Hex;

async function main() {
  switch (command) {
    case "send": {
      const key = keyFrom(values["key-file"] ?? join(ROOT, ".secrets", "tester.json"));
      const result = await sendIntent(network, store, key, {
        kind: values.kind as "arrive" | "pay" | "action",
        amount: parseUnits(values.amount ?? "1", 6),
        ...(values.to ? { to: values.to as Hex } : {}),
        ...(values.name ? { name: values.name } : {}),
        ...(values.adapter ? { adapter: values.adapter } : {}),
        ...(values.invoice ? { invoice: values.invoice } : {}),
        ...(values.fallback ? { fallback: values.fallback as Hex } : {}),
        acceptFallback: values["accept-fallback"] ?? false,
        ...(values.gas ? { gasDrop: values.gas === "yes" } : {}),
        recoveryDir: home,
      });
      console.log(JSON.stringify(result, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
      break;
    }
    case "resume": {
      const result = await finish(clientFor(network, store), values.id as Hex);
      console.log(result.decision);
      break;
    }
    case "recover": {
      const session = importRecovery(readFileSync(values.file!, "utf8"));
      await store.put(session);
      console.log(`imported ${session.id} (${session.status}); continuing`);
      const result = await finish(clientFor(network, store), session.id);
      console.log(result.decision);
      break;
    }
    case "locks": {
      if (!values.depositor || !isAddress(values.depositor)) throw new Error("--depositor <address> required");
      const reader = new ChainReader({ source: network.source, qie: { ...network.qie, quorum: 1 } });
      const fromBlock = values["from-block"] ? BigInt(values["from-block"]) : await reader.sourceBlockSecondsAgo(Number(values.hours ?? 48) * 3600);
      const locks = await reader.locksOf(values.depositor, fromBlock);
      const now = Math.floor(Date.now() / 1000);
      for (const lock of locks) {
        const refundable = lock.status === "locked" && now >= Number(lock.expiry);
        console.log(`${lock.id}  ${lock.status.padEnd(8)}  ${Number(lock.amount) / 1e6} USDC  ${refundable ? "REFUNDABLE now" : `expiry ${new Date(Number(lock.expiry) * 1000).toISOString()}`}`);
      }
      if (locks.length === 0) console.log("no locks found in range");
      break;
    }
    case "refund": {
      const payer = privateKeyToAccount(keyFrom(values["payer-key-file"]!));
      const chain = network.source.chainId === base.id ? base : baseSepolia;
      const wallet = createWalletClient({ account: payer, chain, transport: sourceTransport(network) });
      const hash = await wallet.sendTransaction({
        to: network.source.escrow,
        data: encodeFunctionData({ abi: sourceEscrowAbi, functionName: "refund", args: [values.id as Hex] }),
      });
      console.log(`refund sent: ${network.source.explorer}/tx/${hash}`);
      break;
    }
    case "campaign": {
      if (network.name !== "testnet") throw new Error("the campaign runs on testnet only");
      await runCampaign(network, home, values.amount ? parseUnits(values.amount, 6) : undefined);
      break;
    }
    default:
      console.log(HELP);
  }
}

main().catch((error) => {
  console.error(`error: ${(error as Error).message}`);
  process.exit(1);
});

