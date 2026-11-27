#!/usr/bin/env bash
# Deploy Sureword on QIE and verify its source, recording it in examples/sureword/deployments/<network>.json.
#   examples/sureword/scripts/deploy.sh testnet|mainnet
# The deployer key comes from the repository's .secrets/deployer.json and is never printed.
# Mainnet caps what the contract can hold at 20 QUSDC until an independent review.
set -euo pipefail

network="${1:?usage: deploy.sh testnet|mainnet}"
root="$(cd "$(dirname "$0")/../../.." && pwd)"
here="$root/examples/sureword"

case "$network" in
  testnet)
    rpc=https://rpc4testnet.qie.digital chain=1983 verifier=https://testnet.qie.digital/api/
    # Landfall's sandbox publishes a test QUSDC and test QIE ID registries on QIE testnet.
    landfall="$root/deployments/testnet/destination.json"
    token=$(jq -r .qusdc "$landfall") free=$(jq -r .freeIds "$landfall") paid=$(jq -r .paidIds "$landfall")
    max_held=1000000000000 ;;
  mainnet)
    rpc=https://rpc1mainnet.qie.digital chain=1990 verifier=https://mainnet.qie.digital/api/
    token=0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5 free=0x8777d01d509D0eA71FB38F88F79867da558d5018 paid=0xCFBcBCA93c607590b211c81C7DBcdbd7eD6CC6ED
    max_held=20000000 ;;
  *) echo "usage: deploy.sh testnet|mainnet" >&2; exit 1 ;;
esac

cd "$here/contracts"
if [[ -f "$here/deployments/$network.json" && "${FORCE:-}" != 1 ]]; then
  echo "already deployed: $(jq -r .sureword "$here/deployments/$network.json") (FORCE=1 to redeploy)"
else
  DEPLOYER_KEY="$(jq -r .privateKey "$root/.secrets/deployer.json")" NETWORK="$network" QUSDC="$token" QIE_FREE_IDS="$free" QIE_PAID_IDS="$paid" MAX_HELD="$max_held" \
    forge script script/DeploySureword.s.sol:DeploySureword --rpc-url "$rpc" --broadcast --slow --legacy
fi

address=$(jq -r .sureword "$here/deployments/$network.json")
args=$(cast abi-encode 'c(address,address,address,uint256)' "$token" "$free" "$paid" "$max_held")
# Blockscout first, then Sourcify, whose results Blockscout also shows. Explorers index new contracts with a delay,
# so a first attempt can fail; rerunning this script only retries verification.
out=$(forge verify-contract "$address" src/Sureword.sol:Sureword --chain "$chain" --verifier blockscout --verifier-url "$verifier" \
  --constructor-args "$args" --watch 2>&1 | grep -E "Pass|already verified|Fail|Error" | tail -1 || true)
if ! echo "$out" | grep -qE "Pass|already verified"; then
  echo "blockscout: ${out:-no answer}"
  out=$(forge verify-contract "$address" src/Sureword.sol:Sureword --chain "$chain" --verifier sourcify --constructor-args "$args" --watch 2>&1 \
    | grep -E "match|already|Fail|Error" | tail -1 || true)
fi
echo "verification: ${out:-no answer}"
echo "sureword $network: $address"
