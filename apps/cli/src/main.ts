#!/usr/bin/env -S npx tsx
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { type SourceChainKey, sourceEscrowAbi } from "@landfall/protocol";
import { ChainReader, importRecovery } from "@landfall/sdk";
import { FileStore } from "@landfall/sdk/node";
import { type Hex, createWalletClient, defineChain, encodeFunctionData, isAddress, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { runCampaign } from "./campaign.js";
import { type CctpDestination, type ChainName, type Role, acquireQieViaBsc, balances, cctp, depositToL2, officialRoute, send, vaultMint } from "./ops.js";
import { type NetworkName, ROOT, loadDepartNetwork, loadNetwork, sourceTransport } from "./networks.js";
import { clientFor, finish, sendIntent } from "./run.js";

const HELP = `landfall: Landfall from the command line

  landfall send     --network testnet|mainnet [--source base|ethereum|arbitrum|optimism] --kind arrive|pay|action --amount <usdc>
                    [--to <qie address>] [--name <name.qie>] [--adapter <name>] [--invoice <ref>] [--plan-id <imole plan>]
                    [--key-file <depositor key json>] [--fallback <qie address>] [--accept-fallback]
                    [--gas yes|no]   deliver QIE for gas (paid in the fee); default yes for arrive, no otherwise
                    [--direction depart]   leave QIE instead: QUSDC on QIE → USDC on Base (arrive only)
  landfall resume   --network <n> --id <intent id>              continue a saved session until it ends
  landfall recover  --network <n> --file <recovery.json>       finish or unwind an intent from its recovery file
  landfall locks    --network <n> --depositor <address> [--hours <lookback, default 48>] [--from-block <n>]
                                                               find a depositor's locks by address alone
  landfall refund   --network <n> --id <intent id> --payer-key-file <json>
                                                               refund an expired lock from any funded account
  landfall campaign --network testnet [--amount <usdc>]        the recorded testnet campaign (docs/results/testnet)

Operations on the mainnet operational wallets (recorded under docs/results/baseline; add --dry-run to simulate):
  landfall ops balances
  landfall ops send --chain base|ethereum|arbitrum|optimism|bsc|qie --from <role> --to <role> --amount <x> [--token usdc]
  landfall ops cctp --from <role> --to <role> --usdc <x> [--src-chain base|ethereum|arbitrum|optimism] [--dest …] [--burn <tx>]
                                                              USDC on Base → the recipient's address there (filler pays the mint)
  landfall ops deposit --chain arbitrum|optimism --from <role> --amount <eth>   ETH from Ethereum through the rollup's L1 bridge
  landfall ops acquire-qie-bsc --bnb <amount> [--slippage-bps 200]
  landfall ops official-route --usdc <amount> [--max-eth-base-fee <gwei>]   (waits for cheap Ethereum gas)
  landfall ops vault-mint                                     (the route's last step alone: WUSDC → QUSDC)

Sessions and recovery files are kept in ~/.landfall/<network>/, or <network>-depart/ (override with LANDFALL_HOME).`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    network: { type: "string", default: "testnet" },
    source: { type: "string" },
    direction: { type: "string" },
    kind: { type: "string" },
    amount: { type: "string" },
    to: { type: "string" },
    name: { type: "string" },
    adapter: { type: "string" },
    invoice: { type: "string" },
    "plan-id": { type: "string" },
    "key-file": { type: "string" },
    "payer-key-file": { type: "string" },
    fallback: { type: "string" },
    "accept-fallback": { type: "boolean", default: false },
    gas: { type: "string" },
    "max-fee": { type: "string" },
    id: { type: "string" },
    file: { type: "string" },
    depositor: { type: "string" },
    "from-block": { type: "string" },
    hours: { type: "string" },
    chain: { type: "string" },
    from: { type: "string" },
    token: { type: "string" },
    bnb: { type: "string" },
    usdc: { type: "string" },
    "slippage-bps": { type: "string" },
    "max-eth-base-fee": { type: "string" },
    dest: { type: "string" },
    "src-chain": { type: "string" },
    burn: { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
});

const command = positionals[0];
// A recovery file names its own source chain; otherwise --source picks it (Base by default).
const recovered = command === "recover" && values.file ? importRecovery(readFileSync(values.file, "utf8")) : null;
const network =
  command === "ops"
    ? loadNetwork("testnet")
    : values.direction === "depart"
      ? loadDepartNetwork(values.network as NetworkName)
      : loadNetwork(values.network as NetworkName, recovered ? recovered.intent.route.srcChainId : (values.source as SourceChainKey | undefined));
const home = join(process.env.LANDFALL_HOME ?? join(homedir(), ".landfall"), network.direction === "depart" ? `${network.name}-depart` : network.name);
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
        ...(values["plan-id"] ? { planId: values["plan-id"] } : {}),
        ...(values.fallback ? { fallback: values.fallback as Hex } : {}),
        acceptFallback: values["accept-fallback"] ?? false,
        ...(values.gas ? { gasDrop: values.gas === "yes" } : {}),
        ...(values["max-fee"] ? { maxFee: parseUnits(values["max-fee"], 6) } : {}),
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
      const session = recovered!;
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
      const chain = defineChain({ id: network.source.chainId, name: network.label, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: network.source.rpcUrls } } });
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
    case "ops": {
      const dryRun = values["dry-run"] ?? false;
      const sub = positionals[1];
      if (sub === "balances") await balances();
      else if (sub === "send") await send({ chain: values.chain as ChainName, from: values.from as Role, to: values.to as Role, amount: values.amount!, ...(values.token === "usdc" ? { token: "usdc" as const } : {}), dryRun });
      else if (sub === "acquire-qie-bsc") await acquireQieViaBsc({ bnb: values.bnb!, slippageBps: Number(values["slippage-bps"] ?? 200), dryRun });
      else if (sub === "vault-mint") await vaultMint({ dryRun });
      else if (sub === "cctp") await cctp({ usdc: values.usdc!, from: values.from as Role, to: values.to as Role, dest: (values.dest ?? "ethereum") as CctpDestination, ...(values["src-chain"] ? { src: values["src-chain"] as CctpDestination } : {}), dryRun, ...(values.burn ? { burn: values.burn as Hex } : {}) });
      else if (sub === "deposit") await depositToL2({ chain: values.chain as "arbitrum" | "optimism", from: values.from as Role, amount: values.amount!, dryRun });
      else if (sub === "official-route") await officialRoute({ usdc: values.usdc!, dryRun, ...(values["max-eth-base-fee"] ? { maxEthBaseFeeGwei: Number(values["max-eth-base-fee"]) } : {}) });
      else console.log(HELP);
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

