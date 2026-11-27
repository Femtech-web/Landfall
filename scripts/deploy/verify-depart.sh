#!/usr/bin/env bash
# Verify the reverse route's contracts recorded in deployments/<network>/depart/: DepartEscrow on QIE, and NoNames and
# DestinationExecutor on Base. Constructor arguments are read back from the deployed contracts. Safe to rerun.
#   scripts/deploy/verify-depart.sh testnet|mainnet
set -euo pipefail

NETWORK="${1:?usage: verify-depart.sh testnet|mainnet}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/contracts/evm"
field() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$ROOT/deployments/$NETWORK/depart/$1.json" "$2"; }

case "$NETWORK" in
  testnet) QIE_CHAIN=1983 QIE_RPC=https://rpc4testnet.qie.digital QIE_VERIFIER=https://testnet.qie.digital/api/ BASE_CHAIN=84532 BASE_RPC=https://sepolia.base.org BASE_VERIFIER=https://base-sepolia.blockscout.com/api/ ;;
  mainnet) QIE_CHAIN=1990 QIE_RPC=https://rpc1mainnet.qie.digital QIE_VERIFIER=https://mainnet.qie.digital/api/ BASE_CHAIN=8453 BASE_RPC=https://mainnet.base.org BASE_VERIFIER=https://base.blockscout.com/api/ ;;
esac

# Blockscout first; Sourcify when Blockscout's API does not answer (its results show on Blockscout too).
verify() {
  local chain="$1" verifier="$2" address="$3" contract="$4" args="${5:-}" out
  echo "-- $contract at $address (chain $chain)"
  out=$(forge verify-contract "$address" "$contract" --chain "$chain" --verifier blockscout --verifier-url "$verifier" \
    ${args:+--constructor-args "$args"} --watch 2>&1 | grep -E "Pass|already verified|Fail|Error" | head -2 || true)
  if echo "$out" | grep -qE "Pass|already verified"; then echo "$out"; return; fi
  forge verify-contract "$address" "$contract" --chain "$chain" --verifier sourcify \
    ${args:+--constructor-args "$args"} --watch 2>&1 | grep -E "match|already|Fail|Error" | head -2 || true
}
num() { cast call "$1" "$2()(uint256)" --rpc-url "$3" | awk '{print $1}'; }

escrow=$(field source sourceEscrow)
verify $QIE_CHAIN $QIE_VERIFIER "$escrow" src/source/DepartEscrow.sol:DepartEscrow \
  "$(cast abi-encode 'c(address,uint256,uint256,uint256,uint256,uint256)' "$(field source usdc)" \
    "$(num "$escrow" maxAmount $QIE_RPC)" "$(num "$escrow" maxOpen $QIE_RPC)" "$(num "$escrow" minClaimWindow $QIE_RPC)" \
    "$(num "$escrow" minSettlementGap $QIE_RPC)" "$(num "$escrow" maxLockDuration $QIE_RPC)")"

none=$(field destination noNames)
executor=$(field destination destinationExecutor)
verify $BASE_CHAIN $BASE_VERIFIER "$none" src/destination/NoNames.sol:NoNames
verify $BASE_CHAIN $BASE_VERIFIER "$executor" src/destination/DestinationExecutor.sol:DestinationExecutor \
  "$(cast abi-encode 'c(address,address,address,uint256,uint256,address[])' "$(field destination qusdc)" "$none" "$none" \
    "$(num "$executor" minClaimWindow $BASE_RPC)" "$(num "$executor" minSettlementGap $BASE_RPC)" "[]")"
