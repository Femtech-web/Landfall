#!/usr/bin/env bash
# Generate Landfall's operational keys into .secrets/ (git-ignored, mode 600). Prints addresses only; private keys
# never leave the files. Existing keys are never overwritten. The same EOA address is used on Base, Ethereum, BNB
# Chain and QIE.
#   deployer  deploys the contracts on Base and QIE
#   filler    holds QUSDC inventory and QIE gas; fills intents; runs the official-bridge baseline and replenishment
#   operator  relayer + keeper: submits Base locks, redeems for the filler, refunds and resubmits revealed secrets
#   tester    a depositor wallet for the first live loop and judge mode
#   depart-operator  the reverse route's relayer + keeper (QIE → Base), so the two fillers never share a nonce
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="$ROOT/.secrets"
mkdir -p "$DIR"
chmod 700 "$DIR"

for role in deployer filler operator tester depart-operator; do
  file="$DIR/$role.json"
  if [ ! -f "$file" ]; then
    cast wallet new --json | python3 -c '
import json, sys
w = json.load(sys.stdin)[0]
json.dump({"role": sys.argv[1], "address": w["address"], "privateKey": w["private_key"]}, open(sys.argv[2], "w"))
' "$role" "$file"
    chmod 600 "$file"
  fi
  printf "%-16s %s\n" "$role" "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["address"])' "$file")"
done
