#!/usr/bin/env bash
# B1 + B4: run the fork suites against pinned Base and QIE mainnet blocks and record the results as public
# evidence under docs/results/fork-validation/. Pass BASE_FORK_BLOCK / QIE_FORK_BLOCK to reproduce a recorded run;
# by default it pins to a block a little behind each chain's head.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/docs/results/fork-validation"
mkdir -p "$OUT"

BASE_RPC_URL="${BASE_RPC_URL:-https://base-rpc.publicnode.com}"
QIE_RPC_URL="${QIE_RPC_URL:-https://rpc1mainnet.qie.digital}"
BASE_FORK_BLOCK="${BASE_FORK_BLOCK:-$(( $(cast block-number --rpc-url "$BASE_RPC_URL") - 30 ))}"
QIE_FORK_BLOCK="${QIE_FORK_BLOCK:-$(( $(cast block-number --rpc-url "$QIE_RPC_URL") - 30 ))}"
export BASE_RPC_URL QIE_RPC_URL BASE_FORK_BLOCK QIE_FORK_BLOCK

STAMP="$(date -u +%Y-%m-%dT%H%MZ)"
COMMIT="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo uncommitted)"

run() {
  local suite="$1" path="$2" block="$3"
  local file="$OUT/$STAMP-$suite.txt"
  {
    echo "suite:   $suite"
    echo "commit:  $COMMIT"
    echo "block:   $block"
    echo "forge:   $(forge --version | head -1)"
    echo
    (cd "$ROOT/contracts/evm" && forge test --match-path "$path" 2>&1 | grep -E '^\[(PASS|FAIL)|Suite result')
  } | tee "$file"
  grep -q "Suite result: ok" "$file"
}

run base-source-escrow 'test/fork/base/*' "$BASE_FORK_BLOCK"
run qie-destination-executor 'test/fork/qie/DestinationExecutor*' "$QIE_FORK_BLOCK"
run qie-depart-escrow 'test/fork/qie/DepartEscrow*' "$QIE_FORK_BLOCK"
echo "recorded in $OUT"
