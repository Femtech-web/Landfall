#!/usr/bin/env bash
# Verify (or re-verify) every Landfall contract recorded in deployments/<network>/ on the chains' Blockscout
# explorers. Safe to rerun: explorers index new contracts with a delay, so a first verification can fail.
#   scripts/deploy/verify.sh testnet|mainnet
set -euo pipefail

NETWORK="${1:?usage: verify.sh testnet|mainnet}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/contracts/evm"
field() { python3 -c 'import json,sys; v=json.load(open(sys.argv[1]))[sys.argv[2]]; print(" ".join(v) if isinstance(v, list) else v)' "$ROOT/deployments/$NETWORK/$1.json" "$2"; }
deployer=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))[\"address\"])" "$ROOT/.secrets/deployer.json")

case "$NETWORK" in
  testnet) SRC_CHAIN=84532 SRC_VERIFIER=https://base-sepolia.blockscout.com/api/ DST_CHAIN=1983 DST_VERIFIER=https://testnet.qie.digital/api/ ;;
  mainnet) SRC_CHAIN=8453 SRC_VERIFIER=https://base.blockscout.com/api/ DST_CHAIN=1990 DST_VERIFIER=https://mainnet.qie.digital/api/ ;;
esac

# Blockscout first; if its API is unreachable (it sits behind a Cloudflare challenge for some clients), Sourcify,
# which needs no key and whose results Blockscout displays.
verify() {
  local chain="$1" verifier="$2" address="$3" contract="$4" args="${5:-}" out
  echo "-- $contract at $address (chain $chain)"
  out=$(forge verify-contract "$address" "$contract" --chain "$chain" --verifier blockscout --verifier-url "$verifier" \
    ${args:+--constructor-args "$args"} --watch 2>&1 | grep -E "Pass|already verified|Fail|Error" | head -2 || true)
  if echo "$out" | grep -qE "Pass|already verified"; then echo "$out"; return; fi
  forge verify-contract "$address" "$contract" --chain "$chain" --verifier sourcify \
    ${args:+--constructor-args "$args"} --watch 2>&1 | grep -E "match|already|Fail|Error" | head -2 || true
}

verify $SRC_CHAIN $SRC_VERIFIER "$(field source sourceEscrow)" src/source/SourceEscrow.sol:SourceEscrow \
  "$(cast abi-encode 'c(address,uint256,uint256,uint256,uint256,uint256)' "$(field source usdc)" "$(field source maxAmount)" \
    "$(field source maxOpen)" "$(field source minClaimWindow)" "$(field source minSettlementGap)" "$(field source maxLockDuration)")"

qusdc=$(field destination qusdc); free=$(field destination freeIds); paid=$(field destination paidIds)
read -r -a adapters <<< "$(field destination adapters)"
read -r -a names <<< "$(field destination adapterNames)"
adapter_list="[$(IFS=,; echo "${adapters[*]}")]"

if [ "$(field destination testnet)" = "True" ]; then
  merchant=$(python3 -c 'import json; print(json.load(open("'"$ROOT"'/.secrets/operator.json"))["address"])')
  verify $DST_CHAIN $DST_VERIFIER "$qusdc" src/testnet/TestQUSDC.sol:TestQUSDC
  verify $DST_CHAIN $DST_VERIFIER "$free" src/testnet/TestQieIdRegistry.sol:TestQieIdRegistry "$(cast abi-encode 'c(bool,address)' false "$deployer")"
  verify $DST_CHAIN $DST_VERIFIER "$paid" src/testnet/TestQieIdRegistry.sol:TestQieIdRegistry "$(cast abi-encode 'c(bool,address)' true "$deployer")"
  verify $DST_CHAIN $DST_VERIFIER "${adapters[0]}" src/testnet/TestMerchantAdapter.sol:TestMerchantAdapter "$(cast abi-encode 'c(address,address)' "$qusdc" "$merchant")"
  verify $DST_CHAIN $DST_VERIFIER "${adapters[1]}" src/testnet/TestMerchantAdapter.sol:TestRejectingAdapter
else
  verify $DST_CHAIN $DST_VERIFIER "${adapters[0]}" src/adapters/ImoleAdapter.sol:ImoleAdapter \
    "$(cast abi-encode 'c(address)' 0xae6501e9c96EaDFB835f11b581D8353cF5e7d8AD)"
fi
verify $DST_CHAIN $DST_VERIFIER "$(field destination destinationExecutor)" src/destination/DestinationExecutor.sol:DestinationExecutor \
  "$(cast abi-encode 'c(address,address,address,uint256,uint256,address[])' "$qusdc" "$free" "$paid" \
    "$(field destination minClaimWindow)" "$(field destination minSettlementGap)" "$adapter_list")"
