#!/usr/bin/env bash
# Deploy the filler/relayer/keeper to Cloudflare: a Worker in front of one Durable Object that owns the engine, its
# SQLite state and a 3 s alarm loop (see services/filler/src/worker.ts).
#   scripts/deploy/filler-cloudflare.sh testnet|mainnet [--secrets | --dry-run]
# --secrets uploads the keys as well: needed on the first deploy and after a key rotation only. Uploading secrets
# creates a Worker version of its own, so it is kept out of ordinary code deploys.
# The deployment addresses come from deployments/<network>/; the filler and operator keys go from .secrets/ straight
# into Worker secrets through a pipe, never printed or written elsewhere. Stop any local instance first: two services
# signing with the same keys collide on nonces.
set -euo pipefail

network="${1:?usage: filler-cloudflare.sh testnet|mainnet [--secrets | --dry-run]}"
flag="${2:-}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root/services/filler"
config="wrangler.$network.jsonc"
[[ -f "$config" ]] || { echo "no $config" >&2; exit 1; }

deployments=$(node -e '
  const fs = require("fs"), dir = process.argv[1];
  const read = (leg) => JSON.parse(fs.readFileSync(`${dir}/${leg}.json`, "utf8"));
  process.stdout.write(JSON.stringify({ source: read("source"), destination: read("destination") }));
' "$root/deployments/$network")

if [[ "$network" == "testnet" ]]; then qie_rpc="https://rpc4testnet.qie.digital"; else qie_rpc="https://rpc1mainnet.qie.digital"; fi
# Scanners start near the head; once running, the Durable Object keeps its own cursors.
from_block=$(cast block-number --rpc-url "$qie_rpc")
from_block=$((from_block - 100))

if [[ "$flag" == "--dry-run" ]]; then
  npx wrangler deploy --config "$config" --define "__DEPLOYMENTS__:$deployments" --var "DESTINATION_FROM_BLOCK:$from_block" --dry-run --outdir "${TMPDIR:-/tmp}/landfall-worker"
  exit 0
fi

if [[ "$flag" == "--secrets" ]]; then
  node -e '
  const fs = require("fs"), dir = process.argv[1];
  const key = (role) => JSON.parse(fs.readFileSync(`${dir}/${role}.json`, "utf8")).privateKey;
  process.stdout.write(JSON.stringify({ FILLER_KEY: key("filler"), OPERATOR_KEY: key("operator") }));
' "$root/.secrets" | npx wrangler secret bulk --config "$config"
fi
npx wrangler deploy --config "$config" --define "__DEPLOYMENTS__:$deployments" --var "DESTINATION_FROM_BLOCK:$from_block"
echo "deployed $network: check https://landfall-filler-$network.<your-subdomain>.workers.dev/v1/health"
