#!/usr/bin/env bash
# Balances of every operational address. Reads addresses from .secrets/ (never keys).
#   scripts/ops/balances.sh            mainnet: Base, Ethereum, BNB Chain, QIE
#   scripts/ops/balances.sh testnet    testnet: Base Sepolia, QIE testnet
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NETWORK="${1:-mainnet}"

token() { cast call --rpc-url "$1" "$2" "balanceOf(address)(uint256)" "$3" 2>/dev/null | awk -v d="$4" '{printf "%.6f", $1 / (10 ^ d)}' || echo "?"; }
native() { cast balance --rpc-url "$1" --ether "$2" 2>/dev/null | awk '{printf "%.6f", $1}' || echo "?"; }
addresses() { for f in "$ROOT"/.secrets/*.json; do python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["role"], d["address"])' "$f"; done; }

if [ "$NETWORK" = "testnet" ]; then
  BASE_SEPOLIA_RPC_URL="${BASE_SEPOLIA_RPC_URL:-https://sepolia.base.org}"
  QIE_TESTNET_RPC_URL="${QIE_TESTNET_RPC_URL:-https://rpc4testnet.qie.digital}"
  USDC=0x036CbD53842c5426634e7929541eC2318f3dCF7e
  printf "%-9s %-16s %-16s %-16s\n" role baseSepolia:ETH baseSepolia:USDC qieTestnet:QIE
  addresses | while read -r role a; do
    printf "%-9s %-16s %-16s %-16s\n" "$role" "$(native "$BASE_SEPOLIA_RPC_URL" "$a")" \
      "$(token "$BASE_SEPOLIA_RPC_URL" $USDC "$a" 6)" "$(native "$QIE_TESTNET_RPC_URL" "$a")"
  done
  exit 0
fi

BASE_RPC_URL="${BASE_RPC_URL:-https://base-rpc.publicnode.com}"
ETHEREUM_RPC_URL="${ETHEREUM_RPC_URL:-https://ethereum-rpc.publicnode.com}"
BSC_RPC_URL="${BSC_RPC_URL:-https://bsc-dataseed.binance.org}"
QIE_RPC_URL="${QIE_RPC_URL:-https://rpc1mainnet.qie.digital}"
USDC_BASE=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
USDC_ETH=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48
WQIE_BSC=0x775AcF0Fae2B97789eA58e775789925ADE06b867
QUSDC=0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5
WUSDC=0xA6d5BadE588699aD37dc29110aca0852575e26cb

printf "%-9s %-12s %-12s %-12s %-12s %-12s %-12s %-12s %-12s %-12s\n" role base:ETH base:USDC eth:ETH eth:USDC bsc:BNB bsc:wQIE qie:QIE qie:WUSDC qie:QUSDC
addresses | while read -r role a; do
  printf "%-9s %-12s %-12s %-12s %-12s %-12s %-12s %-12s %-12s %-12s\n" "$role" \
    "$(native "$BASE_RPC_URL" "$a")" "$(token "$BASE_RPC_URL" $USDC_BASE "$a" 6)" \
    "$(native "$ETHEREUM_RPC_URL" "$a")" "$(token "$ETHEREUM_RPC_URL" $USDC_ETH "$a" 6)" \
    "$(native "$BSC_RPC_URL" "$a")" "$(token "$BSC_RPC_URL" $WQIE_BSC "$a" 18)" \
    "$(native "$QIE_RPC_URL" "$a")" "$(token "$QIE_RPC_URL" $WUSDC "$a" 6)" "$(token "$QIE_RPC_URL" $QUSDC "$a" 6)"
done
