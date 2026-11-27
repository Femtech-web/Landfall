# Landfall: a gasless, trust-minimized route from stablecoins on other networks to a completed action on QIE.
#   make build        compile the contracts
#   make test         offline contract suites: unit/fuzz, cross-chain scenarios, stateful invariants, golden vectors
#   make ts-test      TypeScript packages, including the byte-for-byte golden-vector check against the contracts
#   make abis         export the contracts' ABIs into packages/protocol (after any contract change)
#   make golden       regenerate fixtures/golden/intents.json from the contracts (then run ts-test)
#   make fork-base    B1: the source escrow against real USDC on a Base mainnet fork
#   make fork-qie     B4: the destination executor against QUSDC, QIE ID and Imole on a QIE mainnet fork
#   make validate     B1 + B4 pinned to recent blocks, recorded under docs/results/fork-validation/
#   make sources      B5: fetch the verified sources of the QUSDC stack into third_party/ for review
#   make service      the filler/relayer/keeper service on testnet (NETWORK=mainnet for mainnet)
#   make web          the web app's dev server
#   make campaign     the recorded testnet campaign (docs/results/testnet/<stamp>/)
# Requires Foundry. Fork targets read BASE_RPC_URL / QIE_RPC_URL from the environment (public defaults apply).

SHELL := /bin/bash
EVM := contracts/evm

.PHONY: build test ts-test abis golden fork-base fork-qie validate sources service web campaign fmt fmt-check clean hooks

NETWORK ?= testnet

build:
	cd $(EVM) && forge build

test:
	cd $(EVM) && forge test --no-match-path 'test/fork/**'

ts-test:
	pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm -r test

abis: build
	node scripts/build/export-abis.mjs

golden:
	cd $(EVM) && LANDFALL_WRITE_GOLDEN=true forge test --match-contract GoldenVectors

fork-base:
	cd $(EVM) && forge test --match-path 'test/fork/base/*' -vv

fork-qie:
	cd $(EVM) && forge test --match-path 'test/fork/qie/*' -vv

validate:
	bash scripts/validation/run-fork-validation.sh

service:
	cd services/filler && NETWORK=$(NETWORK) pnpm start

web:
	pnpm --filter @landfall/web dev

campaign:
	pnpm --filter @landfall/cli landfall campaign --network testnet

sources:
	bash scripts/validation/fetch-qusdc-sources.sh

fmt:
	cd $(EVM) && forge fmt

fmt-check:
	cd $(EVM) && forge fmt --check

hooks:
	git config core.hooksPath .githooks

clean:
	cd $(EVM) && forge clean
