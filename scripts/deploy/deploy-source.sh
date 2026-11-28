#!/usr/bin/env bash
# Deploy SourceEscrow on a further source chain, record it in deployments/<network>/sources/<chain>.json and verify it.
#   scripts/deploy/deploy-source.sh mainnet ethereum|arbitrum|optimism
#   scripts/deploy/deploy-source.sh testnet sepolia|arbitrumSepolia|optimismSepolia
# Same parameters as the network's Base escrow (Stage 1 caps on mainnet: $2 per intent, $50 open). The filler picks the
# new chain up on its next deploy (scripts/deploy/filler-cloudflare.sh). Reads the deployer key from .secrets/deployer.json
# and never prints it. A chain already recorded is not deployed again unless FORCE=1.
set -euo pipefail

NETWORK="${1:?usage: deploy-source.sh testnet|mainnet <chain>}"
CHAIN="${2:?usage: deploy-source.sh testnet|mainnet <chain>}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
secret() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$ROOT/.secrets/$1.json" "$2"; }

# chain → id, RPC, Circle USDC, Blockscout API
case "$NETWORK:$CHAIN" in
  mainnet:ethereum)        ID=1;        RPC=https://ethereum-rpc.publicnode.com;          USDC=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48; SCOUT=https://eth.blockscout.com/api/ ;;
  mainnet:arbitrum)        ID=42161;    RPC=https://arb1.arbitrum.io/rpc;                 USDC=0xaf88d065e77c8cC2239327C5EDb3A432268e5831; SCOUT=https://arbitrum.blockscout.com/api/ ;;
  mainnet:optimism)        ID=10;       RPC=https://mainnet.optimism.io;                  USDC=0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85; SCOUT=https://optimism.blockscout.com/api/ ;;
  testnet:sepolia)         ID=11155111; RPC=https://ethereum-sepolia-rpc.publicnode.com;  USDC=0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238; SCOUT=https://eth-sepolia.blockscout.com/api/ ;;
  testnet:arbitrumSepolia) ID=421614;   RPC=https://sepolia-rollup.arbitrum.io/rpc;       USDC=0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d; SCOUT=https://arbitrum-sepolia.blockscout.com/api/ ;;
  testnet:optimismSepolia) ID=11155420; RPC=https://sepolia.optimism.io;                  USDC=0x5fd84259d66Cd46123540766Be93DFE6D43130D7; SCOUT=https://optimism-sepolia.blockscout.com/api/ ;;
  *) echo "unknown chain $NETWORK:$CHAIN" >&2; exit 1 ;;
esac
RPC="${RPC_URL:-$RPC}"

if [ "$NETWORK" = mainnet ]; then
  export MAX_AMOUNT=2000000 MAX_OPEN=50000000 MIN_CLAIM_WINDOW=600 MIN_SETTLEMENT_GAP=10800 MAX_LOCK_DURATION=172800
else
  export MAX_AMOUNT=50000000 MAX_OPEN=1000000000 MIN_CLAIM_WINDOW=120 MIN_SETTLEMENT_GAP=600 MAX_LOCK_DURATION=86400
fi
export USDC NETWORK SOURCE_FILE="sources/$CHAIN.json"
FILE="$ROOT/deployments/$NETWORK/$SOURCE_FILE"
mkdir -p "$(dirname "$FILE")"

[ "$(cast chain-id --rpc-url "$RPC")" = "$ID" ] || { echo "RPC $RPC is not chain $ID" >&2; exit 1; }
cd "$ROOT/contracts/evm"
if [ -f "$FILE" ] && [ "${FORCE:-0}" != "1" ]; then
  echo "already deployed: $(tr -d '\n' < "$FILE")"
else
  # FORGE_FLAGS passes gas settings through, e.g. "--gas-estimate-multiplier 110 --with-gas-price 200000000".
  # shellcheck disable=SC2086
  DEPLOYER_KEY="$(secret deployer privateKey)" forge script script/DeploySource.s.sol:DeploySource --rpc-url "$RPC" --broadcast --slow ${FORGE_FLAGS:-} || true
  # The script writes its record while simulating, so a failed broadcast would leave a record of nothing: check the chain.
  # A load-balanced RPC can answer from a node a block behind the receipt, so give the code a minute to appear.
  has_code() { for _ in $(seq 1 12); do [ "$(cast code --rpc-url "$RPC" "$1")" != "0x" ] && return 0; sleep 5; done; return 1; }
  if [ ! -f "$FILE" ] || ! has_code "$(jq -r .sourceEscrow "$FILE")"; then
    rm -f "$FILE"
    echo "deployment failed: no contract on chain, nothing recorded" >&2
    exit 1
  fi
fi

escrow=$(jq -r .sourceEscrow "$FILE")
args=$(cast abi-encode 'c(address,uint256,uint256,uint256,uint256,uint256)' "$USDC" "$MAX_AMOUNT" "$MAX_OPEN" "$MIN_CLAIM_WINDOW" "$MIN_SETTLEMENT_GAP" "$MAX_LOCK_DURATION")
# Blockscout first, then Sourcify. Explorers index new contracts with a delay; rerunning this script only retries this step.
out=$(forge verify-contract "$escrow" src/source/SourceEscrow.sol:SourceEscrow --chain "$ID" --verifier blockscout --verifier-url "$SCOUT" \
  --constructor-args "$args" --watch 2>&1 | grep -E "Pass|already verified|Fail|Error" | tail -1 || true)
if ! echo "$out" | grep -qE "Pass|already verified"; then
  echo "blockscout: ${out:-no answer}"
  out=$(forge verify-contract "$escrow" src/source/SourceEscrow.sol:SourceEscrow --chain "$ID" --verifier sourcify --constructor-args "$args" --watch 2>&1 \
    | grep -E "match|already|Fail|Error" | tail -1 || true)
fi
echo "verification: ${out:-no answer}"
echo "SourceEscrow on $CHAIN ($NETWORK): $escrow"
