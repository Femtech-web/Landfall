import {
  type Abi,
  type AbiEvent,
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  type Hex,
  MethodNotFoundRpcError,
  type PublicClient,
  type Transport,
  type WalletClient,
  createPublicClient,
  decodeEventLog,
  fallback,
  http,
} from "viem";

import { erc20Abi, surewordAbi } from "./abi.js";
import { type OnchainState, STATUS } from "./commitment.js";
import type { Network } from "./config.js";

/**
 * QIE nodes answer eth_fillTransaction with a gas limit that covers only the intrinsic cost, as if the call never ran.
 * viem tries that method first when it prepares a transaction, so it is refused here and viem falls back to
 * eth_estimateGas.
 */
function qieHttp(url: string): Transport {
  const inner = http(url);
  return (config) => {
    const transport = inner(config);
    return {
      ...transport,
      async request(args) {
        if (args.method === "eth_fillTransaction") throw new MethodNotFoundRpcError(new Error("eth_fillTransaction is not reliable on QIE"));
        return transport.request(args);
      },
    } as ReturnType<Transport>;
  };
}

export const qieTransport = (network: Network) => fallback(network.chain.rpcUrls.default.http.map(qieHttp));

const clients = new Map<string, PublicClient>();
export function reader(network: Network): PublicClient {
  let client = clients.get(network.key);
  if (!client) {
    client = createPublicClient({ chain: network.chain, transport: qieTransport(network) }) as PublicClient;
    clients.set(network.key, client);
  }
  return client;
}

const surewordOf = (network: Network): Address => {
  if (!network.deployment) throw new Error(`Sureword is not deployed on ${network.label} yet.`);
  return network.deployment.sureword;
};

export async function readState(network: Network, id: Hex): Promise<OnchainState | null> {
  const r = await reader(network).readContract({ address: surewordOf(network), abi: surewordAbi, functionName: "states", args: [id] });
  const [status, late, deliveredAt, deliverBy, rejectWindow, payWindow, promisor, beneficiary, amount, paid, backing, deliverableHash] = r;
  if (status === 0) return null;
  return { status: STATUS[status]!, late, deliveredAt, deliverBy, rejectWindow, payWindow, promisor, beneficiary, amount, paid, backing, deliverableHash };
}

export interface Account {
  qie: bigint;
  token: bigint;
  reserve: bigint;
  allocated: bigint;
  allowance: bigint;
}

export async function readAccount(network: Network, who: Address): Promise<Account> {
  const client = reader(network);
  const sureword = surewordOf(network);
  const token = network.deployment!.token;
  const [qie, balance, reserve, allocated, allowance] = await Promise.all([
    client.getBalance({ address: who }),
    client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] }),
    client.readContract({ address: sureword, abi: surewordAbi, functionName: "reserveOf", args: [who] }),
    client.readContract({ address: sureword, abi: surewordAbi, functionName: "allocatedOf", args: [who] }),
    client.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [who, sureword] }),
  ]);
  return { qie, token: balance, reserve, allocated, allowance };
}

export interface PublicRecord {
  opened: number;
  kept: number;
  keptLate: number;
  rejected: number;
  missed: number;
  volumeKept: bigint;
}

export async function readRecord(network: Network, who: Address): Promise<PublicRecord> {
  const [opened, kept, keptLate, rejected, missed, volumeKept] = await reader(network).readContract({
    address: surewordOf(network),
    abi: surewordAbi,
    functionName: "records",
    args: [who],
  });
  return { opened, kept, keptLate, rejected, missed, volumeKept };
}

export async function resolveName(network: Network, name: string): Promise<Address | null> {
  const resolved = await reader(network).readContract({ address: surewordOf(network), abi: surewordAbi, functionName: "resolve", args: [name] });
  return /^0x0{40}$/i.test(resolved) ? null : resolved;
}

/** QIE caps eth_getLogs at 10,000 blocks, so history is read in windows from the deployment block. */
const WINDOW = 9_000n;

export async function scanEvents<E extends AbiEvent>(network: Network, event: E, args?: Record<string, unknown>) {
  const client = reader(network);
  const from = BigInt(network.deployment?.deployedAtBlock ?? 0);
  const head = await client.getBlockNumber();
  const windows: [bigint, bigint][] = [];
  for (let start = from; start <= head; start += WINDOW) windows.push([start, start + WINDOW - 1n > head ? head : start + WINDOW - 1n]);
  const logs = [];
  for (let i = 0; i < windows.length; i += 4) {
    const batch = await Promise.all(
      windows.slice(i, i + 4).map(([fromBlock, toBlock]) =>
        client.getLogs({ address: surewordOf(network), event, ...(args ? { args } : {}), fromBlock, toBlock } as Parameters<typeof client.getLogs>[0]),
      ),
    );
    logs.push(...batch.flat());
  }
  return logs as unknown as { args: Record<string, unknown>; blockNumber: bigint; transactionHash: Hex }[];
}

export interface HistoryEntry {
  name: string;
  args: Record<string, unknown>;
  at: number;
  tx: Hex;
}

/** Every event naming the commitment: each one's first indexed topic is the commitment id. */
export async function historyOf(network: Network, id: Hex): Promise<HistoryEntry[]> {
  const client = reader(network);
  const from = BigInt(network.deployment?.deployedAtBlock ?? 0);
  const head = await client.getBlockNumber();
  const logs = [];
  for (let start = from; start <= head; start += WINDOW) {
    const toBlock = start + WINDOW - 1n > head ? head : start + WINDOW - 1n;
    logs.push(...(await client.getLogs({ address: surewordOf(network), fromBlock: start, toBlock })));
  }
  const mine = logs.filter((l) => l.topics[1]?.toLowerCase() === id.toLowerCase());
  const times = new Map<bigint, number>();
  await Promise.all([...new Set(mine.map((l) => l.blockNumber!))].map(async (b) => times.set(b, Number((await client.getBlock({ blockNumber: b })).timestamp))));
  return mine.map((l) => {
    const decoded = decodeEventLog({ abi: surewordAbi, data: l.data, topics: l.topics });
    return { name: decoded.eventName, args: (decoded.args ?? {}) as Record<string, unknown>, at: times.get(l.blockNumber!)!, tx: l.transactionHash! };
  });
}

export const MESSAGES: Record<string, (args: readonly unknown[]) => string> = {
  BadSignature: () => "A signature does not match these terms.",
  BadTerms: () => "These terms are not valid: check the amount, the parties and the dates.",
  AlreadyUsed: () => "This commitment is already on record.",
  InsufficientReserve: ([needed, available]) => `The reserve is short: ${fmt(needed as bigint)} needed, ${fmt(available as bigint)} free.`,
  NameMismatch: () => "That QIE ID no longer points to the freelancer's address.",
  WrongStatus: () => "The commitment is not in a state that allows this.",
  NotParty: () => "Only the named party can do this.",
  TooEarly: () => "Not yet: the window for this has not closed.",
  TooLate: () => "Too late: the window for this has closed.",
  Nothing: () => "There is nothing to do with that amount.",
  CapExceeded: ([room]) => `Sureword holds at most its deployment cap until it is reviewed; room left: ${fmt(room as bigint)}.`,
};

const fmt = (v: bigint) => `${(Number(v) / 1e6).toFixed(2)}`;

/** Turns a failed call into the contract's own reason, when it gave one. */
export function explain(error: unknown): string {
  if (error instanceof BaseError) {
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = revert?.data?.errorName;
    if (name && MESSAGES[name]) return MESSAGES[name]!(revert!.data!.args ?? []);
    if (error.walk((e) => (e as { code?: number }).code === 4001)) return "You declined in your wallet.";
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Simulates first, so a call that would revert costs nothing and shows the contract's reason; then sends with 30%
 * gas headroom, because QIE's estimates leave almost none; then waits for a successful receipt.
 */
export async function send(
  network: Network,
  wallet: WalletClient,
  call: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] },
): Promise<Hex> {
  const client = reader(network);
  const account = wallet.account!;
  await client.simulateContract({ ...call, account } as Parameters<typeof client.simulateContract>[0]);
  const estimate = await client.estimateContractGas({ ...call, account } as Parameters<typeof client.estimateContractGas>[0]);
  const hash = await wallet.writeContract({ ...call, account, chain: network.chain, gas: (estimate * 13n) / 10n } as Parameters<WalletClient["writeContract"]>[0]);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`The transaction reverted: ${hash}`);
  return hash;
}

/** Approves exactly what a call is about to pull, when the standing allowance is short. QUSDC has no permit. */
export async function ensureAllowance(network: Network, wallet: WalletClient, amount: bigint): Promise<Hex | null> {
  const owner = wallet.account!.address;
  const current = await reader(network).readContract({ address: network.deployment!.token, abi: erc20Abi, functionName: "allowance", args: [owner, surewordOf(network)] });
  if (current >= amount) return null;
  return send(network, wallet, { address: network.deployment!.token, abi: erc20Abi, functionName: "approve", args: [surewordOf(network), amount] });
}

export { surewordOf };
