#!/usr/bin/env bash
# Check that a deployed contract runs the expected WASM.
# Usage: ./scripts/verify-deployment.sh <contract-id> <expected-wasm-file> [network]
# Example: ./scripts/verify-deployment.sh CDQL... subscription_manager.optimized.wasm testnet
set -euo pipefail

ID="${1:?contract id required}"
WASM="${2:?path to the expected wasm file required}"
NETWORK="${3:-testnet}"

if [ ! -f "$WASM" ]; then
  echo "Missing expected wasm: $WASM" >&2
  exit 1
fi

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

stellar contract fetch --id "$ID" --network "$NETWORK" --out-file "$TMP"

EXPECTED="$(sha256sum "$WASM" | cut -d' ' -f1)"
ACTUAL="$(sha256sum "$TMP" | cut -d' ' -f1)"

echo "expected: $EXPECTED"
echo "deployed: $ACTUAL"

if [ "$EXPECTED" = "$ACTUAL" ]; then
  echo "OK: deployed WASM matches the expected file."
else
  echo "MISMATCH: deployed WASM differs from the expected file." >&2
  exit 1
fi
