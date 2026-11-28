#!/usr/bin/env bash
# Deploy the reverse route (QUSDC on QIE out to USDC on Base) and record it in deployments/<network>/depart/.
#   scripts/deploy/deploy-depart.sh testnet|mainnet
#   QIE:  DepartEscrow over QUSDC (testnet: Landfall's test QUSDC), with the network's Stage 1 caps
#   Base: NoNames + DestinationExecutor over USDC, no adapters (Arrive only)
# Reads the deployer key from .secrets/deployer.json and never prints it. A recorded leg is skipped unless FORCE=1;
# a leg whose record points at no contract on chain is removed, so a failed broadcast never leaves a false record.
set -euo pipefail

NETWORK="${1:?usage: deploy-depart.sh testnet|mainnet}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
secret() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$ROOT/.secrets/$1.json" "$2"; }
mkdir -p "$ROOT/deployments/$NETWORK/depart"

case "$NETWORK" in
  testnet)
    QIE_RPC=https://rpc4testnet.qie.digital; QIE_ID=1983; QUSDC=$(jq -r .qusdc "$ROOT/deployments/testnet/destination.json")
    DST_RPC=https://sepolia.base.org; DST_ID=84532; USDC=0x036CbD53842c5426634e7929541eC2318f3dCF7e
    export MAX_AMOUNT=50000000 MAX_OPEN=1000000000 MIN_CLAIM_WINDOW=120 MIN_SETTLEMENT_GAP=600 MAX_LOCK_DURATION=86400 ;;
  mainnet)
    QIE_RPC=https://rpc1mainnet.qie.digital; QIE_ID=1990; QUSDC=0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5
    DST_RPC=https://mainnet.base.org; DST_ID=8453; USDC=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
    export MAX_AMOUNT=2000000 MAX_OPEN=50000000 MIN_CLAIM_WINDOW=600 MIN_SETTLEMENT_GAP=10800 MAX_LOCK_DURATION=172800 ;;
  *) echo "unknown network $NETWORK" >&2; exit 1 ;;
esac
export NETWORK

leg() { # leg <name> <rpc> <chain id> <token> <address field> [forge flags]
  local name="$1" rpc="$2" id="$3" token="$4" field="$5"; shift 5
  local file="$ROOT/deployments/$NETWORK/depart/$name.json"
  [ "$(cast chain-id --rpc-url "$rpc")" = "$id" ] || { echo "RPC $rpc is not chain $id" >&2; exit 1; }
  if [ -f "$file" ] && [ "${FORCE:-0}" != "1" ]; then echo "$name already deployed: $(jq -r ".$field" "$file")"; return; fi
  (cd "$ROOT/contracts/evm" && LEG="$name" TOKEN="$token" DEPLOYER_KEY="$(secret deployer privateKey)" \
    forge script script/DeployDepart.s.sol:DeployDepart --rpc-url "$rpc" --broadcast --slow "$@") || true
  # A load-balanced RPC can answer from a node a block behind the receipt, so give the code a minute to appear.
  local address=""; [ -f "$file" ] && address="$(jq -r ".$field" "$file")"
  local found=1; for _ in $(seq 1 12); do [ -n "$address" ] && [ "$(cast code --rpc-url "$rpc" "$address")" != "0x" ] && { found=0; break; }; sleep 5; done
  if [ "$found" != 0 ]; then
    rm -f "$file"; echo "$name leg failed: nothing recorded" >&2; exit 1
  fi
  echo "$name: $(jq -r ".$field" "$file")"
}

leg source "$QIE_RPC" "$QIE_ID" "$QUSDC" sourceEscrow --legacy
leg destination "$DST_RPC" "$DST_ID" "$USDC" destinationExecutor
echo "verify with scripts/deploy/verify-depart.sh $NETWORK"
