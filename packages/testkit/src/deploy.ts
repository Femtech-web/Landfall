import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { destinationExecutorAbi, sourceEscrowAbi } from "@landfall/protocol";
import {
  type Abi,
  type Address,
  type Chain,
  type Hex,
  type WalletClient,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  maxUint256,
} from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";

import type { LocalChain } from "./anvil.js";

const OUT = fileURLToPath(new URL("../../../contracts/evm/out/", import.meta.url));

/** anvil's well-known development keys. */
export const KEYS = {
  deployer: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  filler: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  operator: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  depositor: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  stranger: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
} as const satisfies Record<string, Hex>;

export const ACCOUNTS = Object.fromEntries(
  Object.entries(KEYS).map(([role, key]) => [role, privateKeyToAccount(key)]),
) as Record<keyof typeof KEYS, PrivateKeyAccount>;

function artifact(file: string, name: string): { abi: Abi; bytecode: Hex } {
  const path = `${OUT}${file}/${name}.json`;
  if (!existsSync(path)) throw new Error(`missing ${path}: run \`make build\` first`);
  const json = JSON.parse(readFileSync(path, "utf8"));
  return { abi: json.abi, bytecode: json.bytecode.object };
}

export function chainOf(local: LocalChain): Chain {
  return defineChain({
    id: local.chainId,
    name: `local-${local.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [local.url] } },
  });
}

export function wallet(local: LocalChain, account: PrivateKeyAccount): WalletClient & { account: PrivateKeyAccount; chain: Chain } {
  return createWalletClient({ account, chain: chainOf(local), transport: http(local.url) }) as never;
}

async function deploy(local: LocalChain, file: string, name: string, args: unknown[] = []): Promise<Address> {
  const { abi, bytecode } = artifact(file, name);
  const client = wallet(local, ACCOUNTS.deployer);
  const hash = await client.deployContract({ abi, bytecode, args, account: client.account, chain: client.chain });
  const receipt = await createPublicClient({ transport: http(local.url) }).waitForTransactionReceipt({ hash });
  return receipt.contractAddress!;
}

export interface Deployment {
  usdc: Address;
  escrow: Address;
  qusdc: Address;
  freeIds: Address;
  paidIds: Address;
  sinkAdapter: Address;
  revertingAdapter: Address;
  executor: Address;
  sink: Address;
}

export const mockUsdcAbi = artifact("MockUSDC.sol", "MockUSDC").abi;
export const mockQusdcAbi = artifact("MockQUSDC.sol", "MockQUSDC").abi;
export const mockMetadataAbi = artifact("MockQieMetadata.sol", "MockQieMetadata").abi;

/** Deploys Landfall on two local chains with the same parameters as the Base Stage 1 deployment. */
export async function deployLandfall(base: LocalChain, qie: LocalChain): Promise<Deployment> {
  const usdc = await deploy(base, "MockUSDC.sol", "MockUSDC");
  const escrow = await deploy(base, "SourceEscrow.sol", "SourceEscrow", [usdc, 100_000_000n, 1_000_000_000n, 600n, 10_800n, 172_800n]);

  const qusdc = await deploy(qie, "MockQUSDC.sol", "MockQUSDC");
  const freeIds = await deploy(qie, "MockQieMetadata.sol", "MockQieMetadata", [false]);
  const paidIds = await deploy(qie, "MockQieMetadata.sol", "MockQieMetadata", [true]);
  const sink = "0x000000000000000000000000000000000000a11c" as Address;
  const sinkAdapter = await deploy(qie, "SinkAdapter.sol", "SinkAdapter", [qusdc, sink]);
  const revertingAdapter = await deploy(qie, "HostileAdapters.sol", "RevertingAdapter");
  const executor = await deploy(qie, "DestinationExecutor.sol", "DestinationExecutor", [
    qusdc,
    freeIds,
    paidIds,
    600n,
    10_800n,
    [sinkAdapter, revertingAdapter],
  ]);

  const baseDeployer = wallet(base, ACCOUNTS.deployer);
  const qieDeployer = wallet(qie, ACCOUNTS.deployer);
  const baseReader = createPublicClient({ transport: http(base.url) });
  const qieReader = createPublicClient({ transport: http(qie.url) });
  const send = async (client: typeof baseDeployer, reader: typeof baseReader, address: Address, abi: Abi, functionName: string, args: unknown[]) => {
    const hash = await client.writeContract({ address, abi, functionName, args, account: client.account, chain: client.chain });
    await reader.waitForTransactionReceipt({ hash });
  };

  await send(baseDeployer, baseReader, usdc, mockUsdcAbi, "mint", [ACCOUNTS.depositor.address, 1_000_000_000n]);
  await send(qieDeployer, qieReader, qusdc, mockQusdcAbi, "mint", [ACCOUNTS.filler.address, 10_000_000_000n]);
  const fillerQie = wallet(qie, ACCOUNTS.filler);
  await send(fillerQie, qieReader, qusdc, mockQusdcAbi, "approve", [executor, maxUint256]);

  return { usdc, escrow, qusdc, freeIds, paidIds, sinkAdapter, revertingAdapter, executor, sink };
}

/** A further source chain: its own USDC and escrow (Stage 1 parameters), with the depositor funded. */
export async function deploySource(chain: LocalChain): Promise<{ usdc: Address; escrow: Address }> {
  const usdc = await deploy(chain, "MockUSDC.sol", "MockUSDC");
  const escrow = await deploy(chain, "SourceEscrow.sol", "SourceEscrow", [usdc, 100_000_000n, 1_000_000_000n, 600n, 10_800n, 172_800n]);
  const deployer = wallet(chain, ACCOUNTS.deployer);
  const hash = await deployer.writeContract({ address: usdc, abi: mockUsdcAbi, functionName: "mint", args: [ACCOUNTS.depositor.address, 1_000_000_000n], account: deployer.account, chain: deployer.chain });
  await createPublicClient({ transport: http(chain.url) }).waitForTransactionReceipt({ hash });
  return { usdc, escrow };
}

/**
 * The reverse route on two local chains: a DepartEscrow over QUSDC on QIE, and a DestinationExecutor over USDC (with
 * no names and no adapters) on Base. The depositor holds QUSDC on QIE; the filler holds USDC on Base and has approved
 * the executor.
 */
export async function deployDepart(qie: LocalChain, base: LocalChain): Promise<{ qusdc: Address; escrow: Address; usdc: Address; executor: Address }> {
  const qusdc = await deploy(qie, "MockQUSDC.sol", "MockQUSDC");
  const escrow = await deploy(qie, "DepartEscrow.sol", "DepartEscrow", [qusdc, 100_000_000n, 1_000_000_000n, 600n, 10_800n, 172_800n]);
  const usdc = await deploy(base, "MockUSDC.sol", "MockUSDC");
  const none = await deploy(base, "NoNames.sol", "NoNames");
  const executor = await deploy(base, "DestinationExecutor.sol", "DestinationExecutor", [usdc, none, none, 600n, 10_800n, []]);
  const send = async (chain: LocalChain, from: PrivateKeyAccount, address: Address, abi: Abi, functionName: string, args: unknown[]) => {
    const client = wallet(chain, from);
    const hash = await client.writeContract({ address, abi, functionName, args, account: client.account, chain: client.chain });
    await createPublicClient({ transport: http(chain.url) }).waitForTransactionReceipt({ hash });
  };
  await send(qie, ACCOUNTS.deployer, qusdc, mockQusdcAbi, "mint", [ACCOUNTS.depositor.address, 1_000_000_000n]);
  await send(base, ACCOUNTS.deployer, usdc, mockUsdcAbi, "mint", [ACCOUNTS.filler.address, 10_000_000_000n]);
  await send(base, ACCOUNTS.filler, usdc, mockUsdcAbi, "approve", [executor, maxUint256]);
  return { qusdc, escrow, usdc, executor };
}

export { destinationExecutorAbi, sourceEscrowAbi };
