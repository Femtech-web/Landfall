/**
 * Operations on the filler's own wallets: moving funds between roles, buying QIE for gas, and running the official
 * USDC → QUSDC route (the baseline measurement, and the filler's rebalancing cycle). Every step is recorded with its
 * transaction, fee and time under docs/results/baseline/, so these runs are evidence, not just plumbing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { QIE, SOURCE_CHAINS, qieHttp } from "@landfall/protocol";
import { toJson } from "@landfall/sdk";
import {
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  createPublicClient,
  createWalletClient,
  defineChain,
  erc20Abi,
  fallback,
  formatEther,
  formatUnits,
  http,
  pad,
  parseAbi,
  parseEther,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum, base, bsc, mainnet, optimism } from "viem/chains";

import { ROOT } from "./networks.js";

export type Role = "deployer" | "filler" | "operator" | "tester" | "depart-operator";
export type ChainName = "base" | "ethereum" | "bsc" | "qie" | "arbitrum" | "optimism";
export type CctpChain = "base" | "ethereum" | "arbitrum" | "optimism";
export type CctpDestination = CctpChain;

const qieChain = defineChain({ id: QIE.chainId, name: "QIE", nativeCurrency: { name: "QIE", symbol: "QIE", decimals: 18 }, rpcUrls: { default: { http: [...QIE.rpcUrls] } } });
const CHAINS: Record<ChainName, { chain: Chain; rpcUrls: string[]; native: string }> = {
  base: { chain: base, rpcUrls: [...SOURCE_CHAINS.base.rpcUrls], native: "ETH" },
  ethereum: { chain: mainnet, rpcUrls: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"], native: "ETH" },
  bsc: { chain: bsc, rpcUrls: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"], native: "BNB" },
  qie: { chain: qieChain, rpcUrls: [...QIE.rpcUrls], native: "QIE" },
  arbitrum: { chain: arbitrum, rpcUrls: [...SOURCE_CHAINS.arbitrum.rpcUrls], native: "ETH" },
  optimism: { chain: optimism, rpcUrls: [...SOURCE_CHAINS.optimism.rpcUrls], native: "ETH" },
};

const A = {
  usdcBase: SOURCE_CHAINS.base.usdc as Address,
  usdcEthereum: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as Address,
  tokenMessenger: "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d" as Address,
  messageTransmitter: "0x81D40F21F12A8F0E3252Bccb954D722d4c464B64" as Address,
  ethereumBridge: "0xA2c2CC61f1b6B7c16bEa554c435762Bc523eEB28" as Address,
  wusdc: "0xA6d5BadE588699aD37dc29110aca0852575e26cb" as Address,
  vault: "0xdC20F1fee9e03184ddabcCe96F01E3c570E43D45" as Address,
  qusdc: QIE.qusdc as Address,
  pancakeRouter: "0x10ED43C718714eb63d5aA57B78B54704E256024E" as Address,
  wbnb: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c" as Address,
  wqieBsc: "0x775AcF0Fae2B97789eA58e775789925ADE06b867" as Address,
  wqiePair: "0xdFb12BC53bA3118061dd9650f8BD0B7B329E9836" as Address,
  qieTokenBridgeBsc: "0x5A9808d92a3EC9Cc20CF3f11243Ba64ADCd281Bc" as Address,
  // The rollups' own L1 bridges: Arbitrum One's delayed inbox, OP Mainnet's L1StandardBridge.
  arbitrumInbox: "0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f" as Address,
  optimismL1Bridge: "0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1" as Address,
};
const CCTP_DOMAIN = { ethereum: 0, optimism: 2, arbitrum: 3, base: 6 } as const;
const USDC_ON: Record<CctpChain, Address> = {
  base: A.usdcBase,
  ethereum: A.usdcEthereum,
  arbitrum: SOURCE_CHAINS.arbitrum.usdc as Address,
  optimism: SOURCE_CHAINS.optimism.usdc as Address,
};

const abi = {
  pair: parseAbi(["function getReserves() view returns (uint112, uint112, uint32)", "function token0() view returns (address)"]),
  router: parseAbi(["function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[])"]),
  bridgeBurn: parseAbi(["function burn(uint256 amount)"]),
  messenger: parseAbi(["function depositForBurn(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold)"]),
  transmitter: parseAbi(["function receiveMessage(bytes message, bytes attestation) returns (bool)"]),
  ethereumBridge: parseAbi(["function lock(uint256 amount)"]),
  vault: parseAbi(["function depositAndMint(uint256 amount)"]),
  arbitrumInbox: parseAbi(["function depositEth() payable returns (uint256)"]),
  optimismL1Bridge: parseAbi(["function depositETH(uint32 minGasLimit, bytes extraData) payable"]),
};

const keyOf = (role: Role) => JSON.parse(readFileSync(join(ROOT, ".secrets", `${role}.json`), "utf8")).privateKey as Hex;
export const addressOf = (role: Role) => privateKeyToAccount(keyOf(role)).address;
// QIE writes must never be prepared through its eth_fillTransaction (see qieHttp).
const transportFor = (name: ChainName) => fallback(CHAINS[name].rpcUrls.map((u) => (name === "qie" ? qieHttp(u) : http(u))));
const reader = (name: ChainName) => createPublicClient({ chain: CHAINS[name].chain, transport: transportFor(name), cacheTime: 0 }) as PublicClient;
const signer = (name: ChainName, role: Role) => createWalletClient({ account: privateKeyToAccount(keyOf(role)), chain: CHAINS[name].chain, transport: transportFor(name) });

/** A dated log of one operation: every step with its transaction, native fee and time. */
class Log {
  readonly steps: { at: string; chain: ChainName; step: string; tx?: Hex; feeNative?: string; note?: string }[] = [];
  private readonly started = Date.now();

  constructor(
    private readonly name: string,
    private readonly dryRun: boolean,
  ) {}

  note(chain: ChainName, step: string, note: string) {
    this.steps.push({ at: new Date().toISOString(), chain, step, note });
    console.log(`  ${chain.padEnd(8)} ${step}: ${note}`);
  }

  /** Sends through `send`, waits for success, and records the fee actually paid. Dry runs only describe the step. */
  async tx(chain: ChainName, step: string, send: () => Promise<Hex>, note = ""): Promise<Hex | null> {
    if (this.dryRun) {
      this.note(chain, step, `would send${note ? ` (${note})` : ""}`);
      return null;
    }
    const hash = await send();
    const client = reader(chain);
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 600_000 });
    // QIE's receipts for legacy transactions omit effectiveGasPrice; the transaction's own gas price is what was paid.
    const gasPrice = receipt.effectiveGasPrice ?? (await client.getTransaction({ hash })).gasPrice ?? 0n;
    const fee = receipt.gasUsed * gasPrice + ((receipt as { l1Fee?: bigint | null }).l1Fee ?? 0n);
    this.steps.push({ at: new Date().toISOString(), chain, step, tx: hash, feeNative: `${formatEther(fee)} ${CHAINS[chain].native}`, note });
    console.log(`  ${chain.padEnd(8)} ${step}: ${hash} (${receipt.status}, fee ${formatEther(fee)} ${CHAINS[chain].native})`);
    if (receipt.status !== "success") throw new Error(`${step} reverted: ${hash}`);
    return hash;
  }

  save(extra: Record<string, unknown> = {}) {
    if (this.dryRun) return;
    const dir = join(ROOT, "docs", "results", "baseline");
    mkdirSync(dir, { recursive: true });
    // Seconds included: two runs started in the same minute must not overwrite each other's record.
    const stamp = new Date(this.started).toISOString().replace(/[-:.]/g, "").slice(0, 15) + "Z";
    const record = { operation: this.name, startedAt: new Date(this.started).toISOString(), elapsedSeconds: Math.round((Date.now() - this.started) / 1000), ...extra, steps: this.steps };
    writeFileSync(join(dir, `${stamp}-${this.name}.json`), toJson(record));
    console.log(`recorded docs/results/baseline/${stamp}-${this.name}.json`);
  }
}

async function waitFor<T>(label: string, read: () => Promise<T>, done: (value: T) => boolean, timeoutMs: number, everyMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read().catch(() => null);
    if (value !== null && done(value)) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

/** Move native coin or USDC between our own roles on one chain. */
export async function send(options: { chain: ChainName; from: Role; to: Role; amount: string; token?: "usdc"; dryRun: boolean }) {
  const log = new Log(`send-${options.chain}-${options.token ?? "native"}`, options.dryRun);
  const to = addressOf(options.to);
  const wallet = signer(options.chain, options.from);
  if (options.token === "usdc") {
    const usdc = options.chain === "base" ? A.usdcBase : options.chain === "ethereum" ? A.usdcEthereum : null;
    if (!usdc) throw new Error("USDC sends are supported on base and ethereum");
    await log.tx(options.chain, `USDC ${options.from} → ${options.to}`, () => wallet.writeContract({ address: usdc, abi: erc20Abi, functionName: "transfer", args: [to, parseUnits(options.amount, 6)] }), `${options.amount} USDC`);
  } else {
    await log.tx(options.chain, `${CHAINS[options.chain].native} ${options.from} → ${options.to}`, () => wallet.sendTransaction({ to, value: parseEther(options.amount) }), `${options.amount} ${CHAINS[options.chain].native}`);
  }
  log.save({ from: options.from, to: options.to, amount: options.amount, token: options.token ?? CHAINS[options.chain].native });
}

/** PancakeSwap v2's output for an exact input, 0.25% fee. */
const amountOut = (amountIn: bigint, reserveIn: bigint, reserveOut: bigint) => (amountIn * 9_975n * reserveOut) / (reserveIn * 10_000n + amountIn * 9_975n);

/**
 * Buy QIE for gas through BNB Smart Chain, from the filler's wallet: swap BNB for wQIE on PancakeSwap v2, burn the wQIE
 * through QIE's token bridge (0 fee; it releases native QIE to the same address on QIE), and wait for it to arrive.
 */
export async function acquireQieViaBsc(options: { bnb: string; slippageBps: number; dryRun: boolean }) {
  const log = new Log("qie-via-bsc", options.dryRun);
  const filler = addressOf("filler");
  const bscReader = reader("bsc");
  const qieReader = reader("qie");
  const value = parseEther(options.bnb);

  const [[r0, r1], token0] = await Promise.all([
    bscReader.readContract({ address: A.wqiePair, abi: abi.pair, functionName: "getReserves" }),
    bscReader.readContract({ address: A.wqiePair, abi: abi.pair, functionName: "token0" }),
  ]);
  const [reserveWqie, reserveWbnb] = token0.toLowerCase() === A.wqieBsc.toLowerCase() ? [r0, r1] : [r1, r0];
  const expected = amountOut(value, reserveWbnb, reserveWqie);
  const minOut = (expected * BigInt(10_000 - options.slippageBps)) / 10_000n;
  log.note("bsc", "quote", `${options.bnb} BNB → ≈${formatEther(expected)} wQIE (min ${formatEther(minOut)}; pool ${formatEther(reserveWbnb)} WBNB / ${formatEther(reserveWqie)} wQIE)`);

  if (options.dryRun) {
    // Simulate the swap with the filler's balance overridden, so the plan is checked before any funds arrive.
    await bscReader.simulateContract({
      account: filler,
      address: A.pancakeRouter,
      abi: abi.router,
      functionName: "swapExactETHForTokens",
      args: [minOut, [A.wbnb, A.wqieBsc], filler, BigInt(Math.floor(Date.now() / 1000) + 600)],
      value,
      stateOverride: [{ address: filler, balance: value * 2n }],
    });
    log.note("bsc", "simulation", "the swap succeeds against live reserves");
  }

  const qieBefore = await qieReader.getBalance({ address: filler });
  const wallet = signer("bsc", "filler");
  await log.tx("bsc", "swap BNB → wQIE (PancakeSwap v2)", () =>
    wallet.writeContract({ address: A.pancakeRouter, abi: abi.router, functionName: "swapExactETHForTokens", args: [minOut, [A.wbnb, A.wqieBsc], filler, BigInt(Math.floor(Date.now() / 1000) + 600)], value }),
  );
  if (options.dryRun) return;
  const wqie = await bscReader.readContract({ address: A.wqieBsc, abi: erc20Abi, functionName: "balanceOf", args: [filler] });
  await log.tx("bsc", "burn wQIE through QIE's token bridge", () => wallet.writeContract({ address: A.qieTokenBridgeBsc, abi: abi.bridgeBurn, functionName: "burn", args: [wqie] }), `${formatEther(wqie)} wQIE`);
  const burnedAt = Date.now();
  log.note("qie", "waiting", "for the bridge's backend to release native QIE");
  const after = await waitFor("native QIE on QIE", () => qieReader.getBalance({ address: filler }), (b) => b > qieBefore, 2 * 3600_000);
  log.note("qie", "arrived", `${formatEther(after - qieBefore)} QIE, ${Math.round((Date.now() - burnedAt) / 1000)} s after the burn`);
  log.save({ bnbSpent: options.bnb, wqieBought: formatEther(wqie), qieReceived: formatEther(after - qieBefore), secondsBurnToArrival: Math.round((Date.now() - burnedAt) / 1000) });
}

/**
 * The official route, from the filler's wallets: USDC on Base → Circle CCTP (standard) → USDC on Ethereum → QIE's
 * EthereumBridge.lock → WUSDC minted on QIE → QUSDVault.depositAndMint → QUSDC. It is both the baseline measurement and
 * the filler's rebalancing cycle.
 */
/** Rebalancing is off every user's critical path, so its Ethereum steps can wait for a cheap base fee. */
async function cheapEthereumGas(log: Log, maxGwei: number | undefined) {
  if (maxGwei === undefined) return;
  const ceiling = BigInt(Math.round(maxGwei * 1e9));
  const eth = reader("ethereum");
  for (;;) {
    const base = (await eth.getBlock({ blockTag: "latest" })).baseFeePerGas ?? 0n;
    if (base <= ceiling) return;
    log.note("ethereum", "waiting", `base fee ${formatUnits(base, 9)} gwei is above the ${maxGwei} gwei ceiling`);
    await new Promise((r) => setTimeout(r, 60_000));
  }
}

/**
 * Move USDC from Base to `to`'s address on Ethereum through CCTP, at standard finality (no fast-transfer fee). `from`
 * burns on Base; the filler submits the mint on Ethereum, so the recipient needs no ETH.
 */
/** USDC from one CCTP chain (Base by default) to the recipient's address on another, standard finality; the filler pays the mint. */
export async function cctp(options: { usdc: string; from: Role; to: Role; dest: CctpChain; src?: CctpChain; dryRun: boolean; burn?: Hex }) {
  const { dest } = options;
  const src = options.src ?? "base";
  const names: Record<CctpChain, string> = { base: "Base", ethereum: "Ethereum", arbitrum: "Arbitrum", optimism: "OP Mainnet" };
  const name = names[dest];
  const log = new Log(`cctp-${src}-${dest}-${options.to}`, options.dryRun);
  const amount = parseUnits(options.usdc, 6);
  const recipient = addressOf(options.to);
  const srcWallet = signer(src, options.from);
  const destWallet = signer(dest, "filler");
  const balance = () => reader(dest).readContract({ address: USDC_ON[dest], abi: erc20Abi, functionName: "balanceOf", args: [recipient] });

  // --burn resumes a transfer whose burn is already on Base (for example, when the mint failed for want of gas).
  if (options.burn) log.note("base", "resuming", `from the burn ${options.burn}`);
  else await log.tx(src, `approve USDC → CCTP TokenMessenger (${options.from})`, () => srcWallet.writeContract({ address: USDC_ON[src], abi: erc20Abi, functionName: "approve", args: [A.tokenMessenger, amount] }));
  const burn =
    options.burn ??
    (await log.tx(src, `CCTP depositForBurn → ${options.to} on ${name}`, () =>
      srcWallet.writeContract({ address: A.tokenMessenger, abi: abi.messenger, functionName: "depositForBurn", args: [amount, CCTP_DOMAIN[dest], pad(recipient), USDC_ON[src], pad("0x00"), 0n, 2_000] }),
      `${options.usdc} USDC`,
    ));
  if (options.dryRun || !burn) return;

  log.note(src, "waiting", `for Circle's attestation (standard transfers wait for ${names[src]} finality)`);
  const attested = await waitFor(
    "the CCTP attestation",
    async () => (await (await fetch(`https://iris-api.circle.com/v2/messages/${CCTP_DOMAIN[src]}?transactionHash=${burn}`)).json()) as { messages?: { status: string; message: Hex; attestation: Hex }[] },
    (r) => r.messages?.[0]?.status === "complete",
    60 * 60_000,
    20_000,
  );
  const { message, attestation } = attested.messages![0]!;
  const before = await balance();
  await log.tx(dest, "CCTP receiveMessage (mint USDC, sent by the filler)", () => destWallet.writeContract({ address: A.messageTransmitter, abi: abi.transmitter, functionName: "receiveMessage", args: [message, attestation] }));
  // A load-balanced RPC can still answer from a node a block behind the receipt.
  const minted = (await waitFor("the minted balance", balance, (b) => b > before, 2 * 60_000, 3_000)) - before;
  log.note(dest, "minted", `${formatUnits(minted, 6)} USDC to ${options.to} (${recipient})`);
  log.save({ from: options.from, to: options.to, recipient, dest, usdc: options.usdc, minted: formatUnits(minted, 6) });
}

/** ETH from Ethereum to the same address on Arbitrum or OP Mainnet, through the rollup's own L1 bridge. */
export async function depositToL2(options: { chain: "arbitrum" | "optimism"; from: Role; amount: string; dryRun: boolean }) {
  const log = new Log(`deposit-ethereum-${options.chain}-${options.from}`, options.dryRun);
  const value = parseEther(options.amount);
  const account = addressOf(options.from);
  const wallet = signer("ethereum", options.from);
  const before = await reader(options.chain).getBalance({ address: account });
  const sent = await log.tx("ethereum", `deposit ETH → ${options.chain} (${options.from})`, () =>
    options.chain === "arbitrum"
      ? wallet.writeContract({ address: A.arbitrumInbox, abi: abi.arbitrumInbox, functionName: "depositEth", value })
      : wallet.writeContract({ address: A.optimismL1Bridge, abi: abi.optimismL1Bridge, functionName: "depositETH", args: [200_000, "0x"], value }),
    `${options.amount} ETH`,
  );
  if (options.dryRun || !sent) return;
  log.note(options.chain, "waiting", "for the deposit to arrive on L2");
  // Polled often: spending the arrived ETH before this sees it would hide the arrival.
  const after = await waitFor("the L2 deposit", () => reader(options.chain).getBalance({ address: account }), (b) => b >= before + value, 45 * 60_000, 3_000);
  log.note(options.chain, "arrived", `${formatEther(after - before)} ETH at ${options.from} (${account})`);
  log.save({ from: options.from, chain: options.chain, amount: options.amount });
}

export async function officialRoute(options: { usdc: string; dryRun: boolean; maxEthBaseFeeGwei?: number }) {
  const log = new Log("official-route", options.dryRun);
  const filler = addressOf("filler");
  const amount = parseUnits(options.usdc, 6);
  const baseWallet = signer("base", "filler");
  const ethWallet = signer("ethereum", "filler");
  const qieWallet = signer("qie", "filler");
  const balance = (chain: ChainName, token: Address) => reader(chain).readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [filler] });

  // 1. Base: burn through CCTP, standard finality (no fast-transfer fee).
  await log.tx("base", "approve USDC → CCTP TokenMessenger", () => baseWallet.writeContract({ address: A.usdcBase, abi: erc20Abi, functionName: "approve", args: [A.tokenMessenger, amount] }));
  const burn = await log.tx("base", "CCTP depositForBurn → Ethereum", () =>
    baseWallet.writeContract({ address: A.tokenMessenger, abi: abi.messenger, functionName: "depositForBurn", args: [amount, CCTP_DOMAIN.ethereum, pad(filler), A.usdcBase, pad("0x00"), 0n, 2_000] }),
    `${options.usdc} USDC`,
  );
  if (options.dryRun || !burn) return;

  // 2. Circle's attestation, then the mint on Ethereum.
  log.note("base", "waiting", "for Circle's attestation (standard transfers wait for Base finality)");
  const attested = await waitFor(
    "the CCTP attestation",
    async () => (await (await fetch(`https://iris-api.circle.com/v2/messages/${CCTP_DOMAIN.base}?transactionHash=${burn}`)).json()) as { messages?: { status: string; message: Hex; attestation: Hex }[] },
    (r) => r.messages?.[0]?.status === "complete",
    60 * 60_000,
    20_000,
  );
  const { message, attestation } = attested.messages![0]!;
  const ethBefore = await balance("ethereum", A.usdcEthereum);
  await cheapEthereumGas(log, options.maxEthBaseFeeGwei);
  await log.tx("ethereum", "CCTP receiveMessage (mint USDC)", () => ethWallet.writeContract({ address: A.messageTransmitter, abi: abi.transmitter, functionName: "receiveMessage", args: [message, attestation] }));
  const minted = (await balance("ethereum", A.usdcEthereum)) - ethBefore;

  // 3. Ethereum: lock on QIE's bridge, which credits the same address on QIE.
  await cheapEthereumGas(log, options.maxEthBaseFeeGwei);
  await log.tx("ethereum", "approve USDC → QIE EthereumBridge", () => ethWallet.writeContract({ address: A.usdcEthereum, abi: erc20Abi, functionName: "approve", args: [A.ethereumBridge, minted] }));
  const wusdcBefore = await balance("qie", A.wusdc);
  await log.tx("ethereum", "EthereumBridge.lock", () => ethWallet.writeContract({ address: A.ethereumBridge, abi: abi.ethereumBridge, functionName: "lock", args: [minted] }), `${formatUnits(minted, 6)} USDC`);
  const lockedAt = Date.now();

  // 4. QIE: wait for the bridge operator's WUSDC mint, then mint QUSDC 1:1 in the vault.
  log.note("qie", "waiting", "for the bridge operator to mint WUSDC (historical median 334 s)");
  const wusdc = (await waitFor("WUSDC on QIE", () => balance("qie", A.wusdc), (b) => b > wusdcBefore, 3 * 3600_000)) - wusdcBefore;
  log.note("qie", "WUSDC arrived", `${formatUnits(wusdc, 6)} WUSDC, ${Math.round((Date.now() - lockedAt) / 1000)} s after the lock`);
  await log.tx("qie", "approve WUSDC → QUSDVault", () => qieWallet.writeContract({ address: A.wusdc, abi: erc20Abi, functionName: "approve", args: [A.vault, wusdc], type: "legacy" }));
  const qusdcBefore = await balance("qie", A.qusdc);
  await log.tx("qie", "QUSDVault.depositAndMint", () => qieWallet.writeContract({ address: A.vault, abi: abi.vault, functionName: "depositAndMint", args: [wusdc], type: "legacy" }));
  const qusdc = (await balance("qie", A.qusdc)) - qusdcBefore;
  log.save({ usdcIn: options.usdc, usdcOnEthereum: formatUnits(minted, 6), wusdcMinted: formatUnits(wusdc, 6), qusdcOut: formatUnits(qusdc, 6), secondsLockToWusdc: Math.round((Date.now() - lockedAt) / 1000) });
}

/** The official route's last step on its own: mint QUSDC 1:1 from the filler's WUSDC in QIE's vault. */
export async function vaultMint(options: { dryRun: boolean }) {
  const log = new Log("vault-mint", options.dryRun);
  const filler = addressOf("filler");
  const qie = reader("qie");
  const wallet = signer("qie", "filler");
  const wusdc = await qie.readContract({ address: A.wusdc, abi: erc20Abi, functionName: "balanceOf", args: [filler] });
  if (wusdc === 0n) throw new Error("the filler holds no WUSDC on QIE");
  const gas = await qie.estimateContractGas({ account: filler, address: A.wusdc, abi: erc20Abi, functionName: "approve", args: [A.vault, wusdc] });
  log.note("qie", "plan", `approve and deposit ${formatUnits(wusdc, 6)} WUSDC (approve estimated at ${gas} gas)`);
  await log.tx("qie", "approve WUSDC → QUSDVault", () => wallet.writeContract({ address: A.wusdc, abi: erc20Abi, functionName: "approve", args: [A.vault, wusdc], type: "legacy" }));
  if (options.dryRun) return;
  const before = await qie.readContract({ address: A.qusdc, abi: erc20Abi, functionName: "balanceOf", args: [filler] });
  await log.tx("qie", "QUSDVault.depositAndMint", () => wallet.writeContract({ address: A.vault, abi: abi.vault, functionName: "depositAndMint", args: [wusdc], type: "legacy" }));
  const minted = (await qie.readContract({ address: A.qusdc, abi: erc20Abi, functionName: "balanceOf", args: [filler] })) - before;
  log.note("qie", "minted", `${formatUnits(minted, 6)} QUSDC`);
  log.save({ wusdcIn: formatUnits(wusdc, 6), qusdcOut: formatUnits(minted, 6) });
}

/** Native and USDC balances of every role on every chain. */
export async function balances() {
  const roles: Role[] = ["deployer", "filler", "operator", "tester", "depart-operator"];
  console.log(`${"role".padEnd(16)} ${"base ETH".padEnd(11)} ${"base USDC".padEnd(10)} ${"eth ETH".padEnd(11)} ${"arb ETH".padEnd(11)} ${"op ETH".padEnd(11)} ${"bsc BNB".padEnd(11)} ${"qie QIE".padEnd(10)} qie QUSDC`);
  for (const role of roles) {
    const a = addressOf(role);
    const [be, bu, ee, ae, oe, bb, qq, qu] = await Promise.all([
      reader("base").getBalance({ address: a }),
      reader("base").readContract({ address: A.usdcBase, abi: erc20Abi, functionName: "balanceOf", args: [a] }),
      reader("ethereum").getBalance({ address: a }),
      reader("arbitrum").getBalance({ address: a }),
      reader("optimism").getBalance({ address: a }),
      reader("bsc").getBalance({ address: a }),
      reader("qie").getBalance({ address: a }),
      reader("qie").readContract({ address: A.qusdc, abi: erc20Abi, functionName: "balanceOf", args: [a] }),
    ]);
    const e = (v: bigint) => Number(formatEther(v)).toFixed(6).padEnd(11);
    console.log(`${role.padEnd(16)} ${e(be)} ${formatUnits(bu, 6).padEnd(10)} ${e(ee)} ${e(ae)} ${e(oe)} ${e(bb)} ${Number(formatEther(qq)).toFixed(4).padEnd(10)} ${formatUnits(qu, 6)}`);
  }
}
