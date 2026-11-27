/** Where a result was measured. Results are never promoted between labels. */
export type Label = "local" | "fork" | "testnet" | "mainnet";

export interface Suite {
  id: string;
  title: string;
  label: Label;
  result: string;
  detail: string;
  where: string;
  reproduce: string;
}

export const SUITES: Suite[] = [
  {
    id: "B1",
    title: "Source escrow against Circle's real USDC",
    label: "fork",
    result: "20 / 20",
    detail: "Locks through receiveWithAuthorization with the intent id as the 3009 nonce; tampered, replayed, expired and smart-wallet signatures; refunds and tips.",
    where: "Base mainnet fork, block 62,693,026",
    reproduce: "make fork-base",
  },
  {
    id: "B4",
    title: "Destination executor against QUSDC, QIE ID and Imole",
    label: "fork",
    result: "31 / 31",
    detail: "Real QUSDC transfers, free and paid QIE ID resolution, an Imole solar plan payment, starved-gas griefing, re-pointed names and refusing applications.",
    where: "QIE mainnet fork, block 12,195,126",
    reproduce: "make fork-qie",
  },
  {
    id: "R1",
    title: "Cross-chain adversarial scenarios",
    label: "local",
    result: "20 / 20",
    detail: "Both legs on one EVM: no fill, late fill, last-second reveals, front-run secrets, re-pointed names, starved claims. Three _Unsafe tests prove which assumptions are load-bearing.",
    where: "Foundry, offline",
    reproduce: "make test",
  },
  {
    id: "R2",
    title: "Stateful invariants",
    label: "local",
    result: "9 × 256 runs",
    detail: "16,384 random calls per run across locks, fills, claims, refunds and name changes. Escrow balance equals open locks; value reaches only the depositor's side; no allowance survives.",
    where: "Foundry invariant fuzzing",
    reproduce: "make test",
  },
  {
    id: "R3",
    title: "Golden vectors: contracts ↔ TypeScript",
    label: "local",
    result: "17 / 17",
    detail: "Intent encodings, ids, USDC domain separators, 3009 digests and signatures are byte-identical between Solidity and the SDK.",
    where: "Foundry + vitest",
    reproduce: "make golden",
  },
  {
    id: "R4",
    title: "Depositor client behind hostile endpoints",
    label: "local",
    result: "39 / 39",
    detail: "Two anvil chains behind proxies that go down, lag a block, swallow broadcasts or fabricate fills. The secret is seen only inside the depositor's own claim transaction. Quotes are refused if they add unrequested gas or their itemized fee does not add up.",
    where: "SDK, two local chains",
    reproduce: "pnpm --filter @landfall/sdk test",
  },
  {
    id: "S1",
    title: "Filler, relayer and keeper service",
    label: "local",
    result: "44 / 44",
    detail: "HTTP end to end, cost-based pricing and its acceptance checks, keeper unwinds, leaked-claim resubmission, restarts, skipped-block reconciliation, and QIE's gas-estimation quirks.",
    where: "Service, two local chains",
    reproduce: "pnpm --filter @landfall/filler test",
  },
];

export interface Incident {
  found: string;
  label: Label;
  problem: string;
  fix: string;
}

/** Defects that only live conditions exposed. Each was fixed with a test that fails without the fix. */
export const INCIDENTS: Incident[] = [
  {
    found: "First mainnet intent",
    label: "mainnet",
    problem:
      "The filler had never approved the new mainnet executor to pull its QUSDC (on testnet it had been approved by hand), so the first fill failed. The depositor's 1 USDC stayed locked, the secret was never revealed, and the lock refunds on Base after expiry.",
    fix: "The engine approves the executor itself before a fill when the allowance is short, /v1/health reports it, and a test starts from zero allowance.",
  },
  {
    found: "Mainnet official route",
    label: "mainnet",
    problem: "The operations CLI sent a QIE approve through plain viem; QIE's eth_fillTransaction gave it intrinsic gas only and it reverted (about $0.000005).",
    fix: "The QIE transport guard now lives in @landfall/protocol and is shared by the filler and the CLI.",
  },
  {
    found: "QIE testnet keeper",
    label: "testnet",
    problem: "QIE nodes answer eth_fillTransaction with the intrinsic gas only, so refunds prepared by viem ran out of gas, and were logged as done.",
    fix: "The QIE transport refuses that method (viem falls back to eth_estimateGas), every keeper write must confirm success, and refunds wait for chain time.",
  },
  {
    found: "Campaign run 1",
    label: "testnet",
    problem: "A QIE endpoint timing out during a name lookup was read as \"not a QIE ID\".",
    fix: "Only a contract revert means not found; transport failures surface as NetworkUnavailable and the client retries.",
  },
  {
    found: "Campaign run 1",
    label: "testnet",
    problem: "The public Base Sepolia endpoint timed out three intents before they were signed.",
    fix: "Ordered fallback lists for every source chain, shared by the SDK, CLI, service and web app.",
  },
  {
    found: "Live lock",
    label: "testnet",
    problem: "The API and the keeper tick both tried to lock the same intent (nonce collision).",
    fix: "One serialized writer queue in the service, with a status re-check before every lock.",
  },
  {
    found: "Live settlement",
    label: "testnet",
    problem: "QIE testnet rejects eth_getLogs ranges over 10,000 blocks, so the client could not read its outcome.",
    fix: "Bounded log windows, and the outcome read from the depositor's own claim receipt first.",
  },
  {
    found: "Code review of the scanner",
    label: "local",
    problem: "With endpoints a block apart, the reveal cursor could skip a block, and the keeper would refund a lock the filler had earned.",
    fix: "Scanners trail the head, and every settled fill is reconciled by id independently of the cursor.",
  },
  {
    found: "Browser QA",
    label: "testnet",
    problem: "Hono matched [\"*\"] literally, so browsers were refused by the relayer's CORS policy.",
    fix: "Wildcard passed as \"*\"; an API test asserts a foreign origin is allowed.",
  },
  {
    found: "Browser QA",
    label: "testnet",
    problem: "The SDK called a detached fetch, which browsers reject (\"Illegal invocation\"); Node never showed it.",
    fix: "fetch is looked up on globalThis at call time.",
  },
  {
    found: "Base Sepolia",
    label: "testnet",
    problem: "Circle's Base Sepolia USDC signs as \"USDC\", Base mainnet as \"USD Coin\": a wrong domain makes every signature invalid.",
    fix: "The client reads DOMAIN_SEPARATOR on-chain and refuses to ask for a signature on mismatch.",
  },
];

export const BROWSER_RUN = {
  id: "0xb45076755dd48ad2a42a8f13fa585a1b780d1fc9ffa746fd6232b5610a99c1b6",
  title: "Pay bola.qie 1.00 USDC from this web app",
  seconds: 29,
  steps: [
    ["Signed", "0"],
    ["Locked on Base Sepolia", "+19 s"],
    ["Filled on QIE testnet", "+26 s"],
    ["Claimed by the browser", "+26 s"],
    ["Settled", "+29 s"],
  ],
};
