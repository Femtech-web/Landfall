#!/usr/bin/env bash
# B5: download the verified sources of every contract behind QUSDC from the public Blockscout explorers, so the
# review in docs/validation/b5-qusdc-sources.md can be reproduced. Writes to third_party/qie-stable/ (git-ignored).
set -euo pipefail

OUT="$(cd "$(dirname "$0")/../.." && pwd)/third_party/qie-stable"
mkdir -p "$OUT"

fetch() {
  local label="$1" api="$2" address="$3"
  local dest="$OUT/$label"
  mkdir -p "$dest"
  curl -sf -m 30 "$api/api/v2/smart-contracts/$address" -o "$dest/contract.json"
  python3 - "$dest" <<'EOF'
import json, os, sys
dest = sys.argv[1]
d = json.load(open(os.path.join(dest, "contract.json")))
files = [(d.get("file_path") or "Main.sol", d.get("source_code") or "")]
files += [(s.get("file_path"), s.get("source_code") or "") for s in d.get("additional_sources") or []]
for path, code in files:
    target = os.path.join(dest, "src", path.lstrip("/"))
    os.makedirs(os.path.dirname(target), exist_ok=True)
    open(target, "w").write(code)
meta = {k: d.get(k) for k in ("name", "compiler_version", "evm_version", "optimization_enabled", "is_verified")}
json.dump(meta, open(os.path.join(dest, "meta.json"), "w"), indent=2)
print(f"{os.path.basename(dest):24s} {meta['name']} {meta['compiler_version']} verified={meta['is_verified']} files={len(files)}")
EOF
}

QIE=https://mainnet.qie.digital
ETH=https://eth.blockscout.com

fetch qusdc                 "$QIE" 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5
fetch qusd-vault            "$QIE" 0xdC20F1fee9e03184ddabcCe96F01E3c570E43D45
fetch wusdc                 "$QIE" 0xA6d5BadE588699aD37dc29110aca0852575e26cb
fetch qie-stablecoin-bridge "$QIE" 0x774C7f8Dca344fd1c25aFfC4b968d4A52365F5aE
fetch ethereum-bridge       "$ETH" 0xA2c2CC61f1b6B7c16bEa554c435762Bc523eEB28
