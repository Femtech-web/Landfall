#!/usr/bin/env bash
# Deploy Landfall to one network and verify the sources on the chains' Blockscout explorers.
#   scripts/deploy/deploy.sh testnet   Base Sepolia (source) + QIE testnet (destination, sandbox contracts)
#   scripts/deploy/deploy.sh mainnet   Base (source) + QIE mainnet (destination, real QUSDC/QIE ID, ImoleAdapter)
# Reads the deployer key from .secrets/deployer.json and never prints it. Records deployments/<network>/*.json.
set -euo pipefail

NETWORK="${1:?usage: deploy.sh testnet|mainnet}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
EVM="$ROOT/contracts/evm"
mkdir -p "$ROOT/deployments/$NETWORK"

secret() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$ROOT/.secrets/$1.json" "$2"; }
export DEPLOYER_KEY="$(secret deployer privateKey)"
export NETWORK

case "$NETWORK" in
  testnet)
    SRC_RPC="${BASE_SEPOLIA_RPC_URL:-https://sepolia.base.org}"
    DST_RPC="${QIE_TESTNET_RPC_URL:-https://rpc4testnet.qie.digital}"
    export USDC=0x036CbD53842c5426634e7929541eC2318f3dCF7e
    export MAX_AMOUNT=50000000 MAX_OPEN=1000000000 MIN_CLAIM_WINDOW=120 MIN_SETTLEMENT_GAP=600 MAX_LOCK_DURATION=86400
    export TESTNET=true
    export SANDBOX_NAME_BOLA="$(secret tester address)" SANDBOX_NAME_ADA="$(secret deployer address)"
    export SANDBOX_MERCHANT="$(secret operator address)"
    ;;
  mainnet)
    SRC_RPC="${BASE_RPC_URL:-https://mainnet.base.org}"
    DST_RPC="${QIE_RPC_URL:-https://rpc1mainnet.qie.digital}"
    export USDC=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
    # Stage 1 caps (docs/validation B7): $2 per intent, $50 open.
    export MAX_AMOUNT=2000000 MAX_OPEN=50000000 MIN_CLAIM_WINDOW=600 MIN_SETTLEMENT_GAP=10800 MAX_LOCK_DURATION=172800
    export TESTNET=false
    ;;
  *) echo "unknown network $NETWORK" >&2; exit 1 ;;
esac

# A leg already recorded in deployments/<network>/ is never deployed again unless FORCE=1: rerunning after a partial
# deployment finishes the missing leg instead of creating a second contract.
deployed() { [ -f "$ROOT/deployments/$NETWORK/$1.json" ] && [ "${FORCE:-0}" != "1" ]; }

cd "$EVM"
if deployed source; then echo "source already deployed: $(cat "$ROOT/deployments/$NETWORK/source.json" | tr -d '\n')"
else forge script script/DeploySource.s.sol:DeploySource --rpc-url "$SRC_RPC" --broadcast --slow; fi
if deployed destination; then echo "destination already deployed"
else forge script script/DeployDestination.s.sol:DeployDestination --rpc-url "$DST_RPC" --broadcast --slow --legacy; fi

echo "recorded:"; cat "$ROOT/deployments/$NETWORK/source.json"; echo; cat "$ROOT/deployments/$NETWORK/destination.json"; echo
# Source verification is a separate, retryable step: an explorer API that is down or behind a challenge page must not
# abort a deployment halfway. Rerun scripts/deploy/verify.sh until every contract shows as verified.
"$ROOT/scripts/deploy/verify.sh" "$NETWORK" || echo "verification incomplete: rerun scripts/deploy/verify.sh $NETWORK"
