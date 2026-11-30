# Operations

Commands for running, deploying and operating Landfall. Keys live in `.secrets/` (git-ignored, created by
`scripts/keys/generate.sh`, which prints addresses only); no command prints a private key.

## Run and test

```bash
make build        # compile
make test         # offline contract suites: fuzz, scenarios, invariants, golden vectors
make ts-test      # every TypeScript package: protocol, SDK, filler, widget (golden vectors checked byte for byte)
make fork-base    # B1 on a Base mainnet fork
make fork-qie     # B4 and B8 on a QIE mainnet fork
make validate     # the fork suites pinned to recent blocks, recorded under docs/results/fork-validation/
make service      # the filler/relayer/keeper on testnet, on Node
make web          # the web app at http://localhost:5173
make campaign     # the recorded testnet campaign, written to docs/results/testnet/<stamp>/
make hooks        # enable the pre-commit secret scan
node scripts/check-live.mjs   # every mainnet claim, read live from the chains and the services
```

Fork targets use public RPCs by default; override them with `BASE_RPC_URL` and `QIE_RPC_URL`. The service and CLI take
comma-separated `SOURCE_RPC_URLS`, `QIE_RPC_URLS` and `RPC_URLS_<chainId>` (see `.env.example`).

## Another source chain

Every source chain gets the same escrow with the same caps, and the filler picks it up on its next deploy:

```bash
scripts/deploy/deploy-source.sh mainnet arbitrum   # or ethereum, optimism; testnet: sepolia, arbitrumSepolia, optimismSepolia
scripts/deploy/filler-cloudflare.sh mainnet
pnpm --filter @landfall/cli landfall send --network mainnet --source arbitrum --kind arrive --amount 0.5
```

The app offers a chain once its deployment is recorded in `deployments/<network>/sources/` and a real intent has settled
from it.

## Leaving QIE

The reverse route has its own contracts, filler and operator key (`.secrets/depart-operator.json`):

```bash
scripts/deploy/deploy-depart.sh mainnet           # DepartEscrow on QIE; DestinationExecutor + NoNames on Base
scripts/deploy/verify-depart.sh mainnet
scripts/deploy/filler-cloudflare.sh mainnet-depart --secrets
pnpm --filter @landfall/cli landfall send --network mainnet --direction depart --kind arrive --amount 0.5
```

## Hosting

The service runs unchanged in two places:
- **On Node:** `make service`, with state in `node:sqlite`.
- **On Cloudflare:** `scripts/deploy/filler-cloudflare.sh testnet|mainnet|testnet-depart|mainnet-depart [--secrets]`.
  - A Worker fronts one Durable Object per network and direction.
  - The object owns the engine and keeps its state in its own SQLite storage.
  - It ticks every 3 s from an alarm while an intent is open, and every 30 s when idle; a new intent wakes it at once.
  - A one-minute cron restarts the alarm if it ever stops.
  - `/v1/health` reports the build, every chain's reads with their timings, and any errors.

Never run both at once: two services signing with the same keys collide on nonces.

## Mainnet operations

The filler's own wallets are run from the CLI. Each command simulates first with `--dry-run`, and every live run records its
transactions, fees and timings under `docs/results/baseline/`:

```bash
pnpm --filter @landfall/cli landfall ops balances                       # every role on Base, Ethereum, Arbitrum, OP, BSC and QIE
pnpm --filter @landfall/cli landfall ops send --chain qie --from filler --to operator --amount 0.5
pnpm --filter @landfall/cli landfall ops deposit --chain arbitrum --from filler --amount 0.0001     # ETH through the rollup's L1 bridge
pnpm --filter @landfall/cli landfall ops cctp --from filler --to tester --usdc 1 --dest optimism    # USDC on Base → another chain
pnpm --filter @landfall/cli landfall ops acquire-qie-bsc --bnb 0.0055    # BNB → wQIE (PancakeSwap) → QIE token bridge → native QIE
pnpm --filter @landfall/cli landfall ops official-route --usdc 8         # Base USDC → CCTP → Ethereum → QIE bridge → vault → QUSDC
```

The official route is both the baseline measurement and the filler's rebalancing cycle. Whether the filler pays for
itself is answered from its own receipts at `GET /v1/economics`, explained in [`economics`](economics/README.md).

## When the filler runs out

Each direction fills from one balance: QUSDC on QIE for arrivals, USDC on Base for departures. Every quote reads that
balance live and refuses with `insufficient filler inventory` when the payment wouldn't fit, so the user sees the
refusal before signing anything. Two payments quoted at once can both pass the check. The second fill then fails, the
browser never reveals, and both sides refund after their deadlines, as in any unfilled intent. No funds are stranded.

The QIE gas the filler drops on arrival works the same way: without it the fill reverts, then refunds.

To refill, move inventory back across: `ops official-route` for QUSDC on QIE, or `ops cctp --dest base` to gather USDC
on Base from the other chains. Arrivals spend QUSDC and earn USDC on the source chains; departures do the reverse.
Each direction therefore partly refills the other.

## Recover an intent without the website or the service

```bash
pnpm --filter @landfall/cli landfall recover --network mainnet --file landfall-0x….recovery.json
pnpm --filter @landfall/cli landfall locks   --network mainnet --depositor 0xYourAddress
pnpm --filter @landfall/cli landfall refund  --network mainnet --id 0xLockId --payer-key-file key.json
```
