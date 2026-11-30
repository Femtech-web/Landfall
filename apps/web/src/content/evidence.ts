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
    id: "B8",
    title: "Departure escrow against QUSDC",
    label: "fork",
    result: "4 / 4",
    detail: "Real QUSDC locked and claimed to the unit, a stranger's refund after expiry paying the tip, Stage 1 caps and lock rules, and nothing moving without an approval.",
    where: "QIE mainnet fork, block 12,218,840",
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
    result: "41 / 41",
    detail: "Two anvil chains behind proxies that go down, lag a block, swallow broadcasts or fabricate fills. The secret is seen only inside the depositor's own claim transaction. Quotes are refused if they add unrequested gas or their itemized fee does not add up.",
    where: "SDK, two local chains",
    reproduce: "pnpm --filter @landfall/sdk test",
  },
  {
    id: "R5",
    title: "Leaving QIE, both legs",
    label: "local",
    result: "7 / 7",
    detail: "QUSDC on QIE becomes USDC on Base end to end; only the depositor locks, once, inside its window; no fill or no reveal unwinds both legs; wrong secrets and late claims are refused.",
    where: "Foundry, offline",
    reproduce: "make test",
  },
  {
    id: "S1",
    title: "Filler, relayer and keeper service",
    label: "local",
    result: "64 / 64",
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

export interface MainnetRun {
  title: string;
  outcome: string;
  tone: "sea" | "brass" | "signal";
  detail: string;
  txs: { label: string; chain: "base" | "ethereum" | "arbitrum" | "optimism" | "qie"; hash: string }[];
}

/** Every mainnet intent run on 2026-11-27 (docs/results/mainnet/2026-11-27-stage1.md). */
export const MAINNET_RUNS: MainnetRun[] = [
  {
    title: "From Arbitrum: Arrive, 0.5 USDC",
    outcome: "Settled in 13.7 s",
    tone: "sea",
    detail: "Signed by a wallet holding no ETH on Arbitrum and no QIE; it received 0.475539 QUSDC and 0.02 QIE. Locked 1 s and settled 7 s after the quote, by block time.",
    txs: [
      { label: "lock", chain: "arbitrum", hash: "0x825351c8a50f2d31f982764aba5ca2fa49b38c07a6d05fc55905d2db5f6a6576" },
      { label: "fill", chain: "qie", hash: "0x8cf91b5b0e941973673769035ea5cab6820bb05089a5d3c589542901aa302a71" },
      { label: "claim", chain: "qie", hash: "0x00b5dd55b501631c507d594a37627c34cc931c643a60da59eae94d93863fdedf" },
      { label: "redeem", chain: "arbitrum", hash: "0x6d07bd75d3e05e0e8aa77a80dee5c49c15c1d50152d5b47716f056688396b8b2" },
    ],
  },
  {
    title: "From OP Mainnet: Arrive, 0.5 USDC",
    outcome: "Settled in 27.4 s",
    tone: "sea",
    detail: "The cheapest route so far: a 1.4% fee, gas included. The wallet held no ETH on OP and no QIE; it received 0.492976 QUSDC and 0.02 QIE.",
    txs: [
      { label: "lock", chain: "optimism", hash: "0x6ba333b2952aad5c4af0a45ea1e6a02727284a9f5d2d508bacfdf30e7cf7f5d1" },
      { label: "fill", chain: "qie", hash: "0x239108b9f0b6c33ec3c36865f21bcb0f60885fdbf391b4ae72cc92a8a1cd893b" },
      { label: "claim", chain: "qie", hash: "0x4c39a9b3dd50f63ea9d36378d56955ac334e778e64fdd0eefd2876198fe0d807" },
      { label: "redeem", chain: "optimism", hash: "0xf68a66ac3642b01e7c77fa562c3f97b3f479d1f3e351be52964f32b947c63666" },
    ],
  },
  {
    title: "Pay a QIE ID: raynd15003.qie, 0.2 USDC",
    outcome: "Settled in 20.8 s",
    tone: "sea",
    detail: "A free QIE ID claimed in QIE Wallet. The name resolved to the same address on both QIE endpoints before signing, and 0.191947 QUSDC reached it.",
    txs: [
      { label: "lock", chain: "base", hash: "0xf5e6311205c8163253299a86b94eaed70c5a40d97e43f24f7e5f6faa154231b7" },
      { label: "fill", chain: "qie", hash: "0x04bbd3f87e5e7ecf45f3d3b9930dd95924ed52db50402b0a4e2e60147306c9a7" },
      { label: "claim", chain: "qie", hash: "0xa04927bb15b8991edab4c2512285b2c481dc9b7d407dfbf1336d27cfde59bf71" },
      { label: "redeem", chain: "base", hash: "0x516575782c2ad3b4bd5e0bc6b76ef98e6d517d8022d66a758b5e734326eff1cd" },
    ],
  },
  {
    title: "Leaving QIE: 0.5 QUSDC out to Base",
    outcome: "Settled in 93 s",
    tone: "sea",
    detail: "The reverse route. The tester approved and locked on QIE, then received 0.470146 USDC and 0.00001 ETH on Base. A minute of that was a defect, fixed below.",
    txs: [
      { label: "lock", chain: "qie", hash: "0x8f0d14fc8eec230f81accc484b8e600d46fc5a5c9ecd0c7bea3a92a241cb9183" },
      { label: "fill", chain: "base", hash: "0xb3236f96ecdd7705e222c143e41fa0a826df6d6c0c36d31613822501508e6c7c" },
      { label: "claim", chain: "base", hash: "0x29486c972bc48b6e835eabefea6e312035bc17f11b7c7a0c8bfa35c257cf4bc2" },
      { label: "redeem", chain: "qie", hash: "0xfbc7afb40332a05b148708b03605b46ac84c6e77e491631144679ed6ab555c11" },
    ],
  },
  {
    title: "From Ethereum: Arrive, 1 USDC",
    outcome: "Settled in 36 s",
    tone: "sea",
    detail: "The second source chain. Signed by a wallet holding no ETH on Ethereum and no QIE; it received 0.929316 QUSDC and 0.02 QIE. The fee is higher than from Base because Ethereum's gas is.",
    txs: [
      { label: "lock", chain: "ethereum", hash: "0x5c5b1fc695312fbd23ce2914a927e3b95d72bcbbbbd03899d37948ccafde27e9" },
      { label: "fill", chain: "qie", hash: "0x990e22718a9f718684e7c47c1d3add5d5a4ecddc3340ec3467fe73a3a06e2cef" },
      { label: "claim", chain: "qie", hash: "0x08b64178252642767b95b8680f1824d1f9cca6021afdfeab8fbd0951e48728f9" },
      { label: "redeem", chain: "ethereum", hash: "0x53938b1577286363f3aa784f4c4efd292b6f0ae8253bacfc8979206474158fb7" },
    ],
  },
  {
    title: "Arrive, 1 USDC",
    outcome: "Settled in 25.7 s",
    tone: "sea",
    detail: "Signed by a wallet holding no ETH and no QIE. It received 0.962710 QUSDC and 0.02 QIE.",
    txs: [
      { label: "lock", chain: "base", hash: "0x9f797ec288d75f8b774684ea524f52494f5a4c6e0172c4132ba9d2920c9b76d8" },
      { label: "fill", chain: "qie", hash: "0x1604e545ddf03d103ec8dd6f0066443439e16ff89f986834624a94e05597712b" },
      { label: "claim", chain: "qie", hash: "0xf2008c707763a35a3d795ec60218a9ee5c81b0073f39088809b8841930565ff0" },
      { label: "redeem", chain: "base", hash: "0x53e054fa7f3be1a45cc9dc9e98bb74669f8d0134bc93663cb37e15436d980c93" },
    ],
  },
  {
    title: "Imole's public demo solar kit, 0.2 USDC",
    outcome: "Executed in 25.5 s",
    tone: "sea",
    detail: "0.191518 QUSDC paid into plan 2. The kit switched on for about 40 minutes, with the plan 35% paid: the public use Imole's README invites.",
    txs: [
      { label: "lock", chain: "base", hash: "0x5c0849c446a5692b731ecbe590c9328fcdc2ec032781783d2c5d512e6acd350c" },
      { label: "fill", chain: "qie", hash: "0x9b9eb16bd3cc6f8bdee09e41719f0825cee25b3e8fefc9bf22142986d140ebd2" },
      { label: "claim", chain: "qie", hash: "0xa6b8e91f1c2ecdd6ea308d5ad3b25d460f4f3d75d6f90d6ca2d6f803d2ad132f" },
      { label: "redeem", chain: "base", hash: "0x6f997a4241b51130b19fd469b602838ca69a5ac429af2b2ea53a1f2c2f4c0601" },
    ],
  },
  {
    title: "Forced fallback: an action that cannot execute",
    outcome: "Delivered to the payer in 25.8 s",
    tone: "brass",
    detail: "An Imole plan that does not exist. The adapter's preview said no, the payer had accepted delivery, and 0.191474 QUSDC reached them. No call reached Imole.",
    txs: [
      { label: "fill", chain: "qie", hash: "0x12a07600e004c645db927ef83b5ca7318e88ae552a456d68cf8ee75f6fd47e65" },
      { label: "claim", chain: "qie", hash: "0xc710d572ce08c97408db8a4855f58534945cf3e9806f7eef54efdd93e504b5be" },
    ],
  },
  {
    title: "Declined preview: the payer refuses",
    outcome: "Unwound: both legs refunded",
    tone: "brass",
    detail: "The browser saw the action would fail and never revealed. The fill was refunded 5 s after its deadline, then the lock 8 s after its own: 0.197804 USDC back.",
    txs: [
      { label: "fill refund", chain: "qie", hash: "0x87c5fd097782540d8516e8eb119e00dacf9aa9156e9cc9f8cbd9ce7bd3e41737" },
      { label: "lock refund", chain: "base", hash: "0xf4d059720596bc0498eef933af6b95c6b0d0bf02fb58fbcfbcf86b9b59ac2093" },
    ],
  },
  {
    title: "Arrive to someone else: Sureword's client, 0.4 USDC",
    outcome: "Settled in 19.5 s",
    tone: "sea",
    detail: "The recipient got 0.380471 QUSDC and the 0.02 QIE for gas. Sending the gas to the recipient was a fix found by building Sureword.",
    txs: [
      { label: "lock", chain: "base", hash: "0x470375be095686b05b84b1fa9f2216a999b1400009ba13862fe2018c9194d053" },
      { label: "claim", chain: "qie", hash: "0x46bfd837092bb77ea73e4757646dc040e03c6db7084777a61a0c789f60a032e4" },
    ],
  },
  {
    title: "The first intent: never filled",
    outcome: "Refunded 6 s after expiry",
    tone: "signal",
    detail: "The allowance incident below. Nothing was filled, so nothing was revealed, and the keeper refunded 0.997726 USDC to the depositor.",
    txs: [
      { label: "lock", chain: "base", hash: "0x901296ebe427525233d413d44cd793ff492d7f39acd1f71ad5c1f1872e521621" },
      { label: "refund", chain: "base", hash: "0xf5de8375ecd6071a173e78fbb53d06e33b87c9cf921b0b2bf5707bae44790017" },
    ],
  },
];

/** Defects that only live conditions exposed. Each was fixed with a test that fails without the fix. */
export const INCIDENTS: Incident[] = [
  {
    found: "Hosted fillers",
    label: "mainnet",
    problem: "Public RPC providers behind Cloudflare throttled the hosted fillers' shared zone: four fillers ticking every 3 s even when idle, endpoint-ranking pings and retries on every 429. The mainnet filler's reads timed out and it leaked timers until Cloudflare refused more, so quotes stalled for several hours overnight. No intent was open; no funds were at risk.",
    fix: "Fillers tick every 3 s only while an intent is open (30 s idle, woken at once by a new intent), never retry a rate-limited endpoint, mix providers per chain, cache health for 15 s and bound every read. Health now reports the build and every read's timing.",
  },
  {
    found: "Mainnet quotes",
    label: "mainnet",
    problem: "A change to keep health checks fast let a market-price refresh run on after the request that started it had answered. Cloudflare cancels such a request's I/O, so the refresh never settled, and from then on every quote and health check waited on it. The first QIE ID payment failed at the quote, before anything was signed.",
    fix: "The caller that starts a refresh now waits for it; others are answered from the recent reading; a refresh still unsettled after 20 s is abandoned. The alarm keeps prices warm. Two tests reproduce a slow and a hung refresh.",
  },
  {
    found: "Leaving QIE, mainnet",
    label: "mainnet",
    problem: "The keeper read every new destination block in full, looking for leaked claims, while holding the engine's lock. Cheap on QIE, slow on Base: acceptance of the first mainnet departure waited about a minute.",
    fix: "Blocks are read only once a claim key behind an unsettled fill has sent a transaction. The test asserts no whole-block reads when nothing leaked.",
  },
  {
    found: "Leaving QIE, mainnet ledger",
    label: "mainnet",
    problem: "The reverse-route filler's Base client lacked viem's OP-stack formatter, so a receipt's L1 fee stayed a hex string and the mainnet books failed to load.",
    fix: "Base uses viem's own definition, L1 fees are coerced when recorded, stored records are repaired, and the test proxy now reports L1 fees as Base does.",
  },
  {
    found: "Leaving QIE, testnet",
    label: "testnet",
    problem: "On the reverse route the filler's source chain is QIE, and its source writes lacked the eth_fillTransaction guard its QIE destination writes had. The first redemption ran out of gas, 37 times, at testnet gas prices. The secret was already public and the lock was the filler's to redeem, so no funds were at risk.",
    fix: "Source writes on QIE get the guard, 1.3× headroom and legacy type. The departure test runs through the quirk proxy and fails without the fix.",
  },
  {
    found: "First mainnet intent",
    label: "mainnet",
    problem:
      "The filler had never approved the new mainnet executor to pull its QUSDC (on testnet it had been approved by hand), so the first fill failed. The depositor's 1 USDC stayed locked, the secret was never revealed, and the keeper refunded it 6 s after expiry.",
    fix: "The engine approves the executor itself before a fill when the allowance is short, /v1/health reports it, and a test starts from zero allowance.",
  },
  {
    found: "Mainnet ledger",
    label: "mainnet",
    problem: "QIE mainnet receipts leave out effectiveGasPrice for legacy transactions, so the filler stored no gas price and its books failed to load.",
    fix: "The engine falls back to the transaction's own gas price and repairs older records; an RPC proxy now emulates QIE's receipts in the tests.",
  },
  {
    found: "Building Sureword on the public widget",
    label: "mainnet",
    problem: "An Arrive to someone else sent its QIE for gas back to the sender, so the recipient, who needed it, got none.",
    fix: "The SDK sends an Arrive's gas to its recipient by default. Confirmed on testnet, then on mainnet (0.02 QIE to Sureword's client).",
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
