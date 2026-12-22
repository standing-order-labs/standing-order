#!/usr/bin/env bash
# Regenerate the TypeScript bindings in packages/sdk from a deployed contract.
#
# Usage:
#   scripts/generate-bindings.sh [CONTRACT_ID] [NETWORK]
#
# Arguments:
#   CONTRACT_ID  Deployed subscription-manager contract id (C...). Defaults to
#                the newest subscription-manager row in docs/deployments/testnet.md.
#   NETWORK      Stellar CLI network name (testnet, mainnet, futurenet, or one
#                added with `stellar network add`). Defaults to testnet.
#
# Requires the Stellar CLI (`stellar`). Only packages/sdk/src/generated/ is
# rewritten; hand-written code in packages/sdk/src/index.ts is left alone.
# The generator embeds the contract id and network passphrase in `networks`.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/packages/sdk/src/generated/index.ts"
NETWORK="${2:-testnet}"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 0
fi

if [[ -n "${1:-}" ]]; then
  CONTRACT_ID="$1"
else
  # Last subscription-manager row in the testnet deployments table.
  CONTRACT_ID="$(grep -E '^\|[[:space:]]*`?subscription-manager`?[[:space:]]*\|' "$ROOT/docs/deployments/testnet.md" \
    | tail -n 1 | awk -F'|' '{gsub(/[[:space:]]/, "", $4); print $4}')"
  if [[ "$NETWORK" != "testnet" ]]; then
    echo "error: pass a CONTRACT_ID for network '$NETWORK'; the default comes from the testnet deployments table" >&2
    exit 1
  fi
fi

if [[ ! "$CONTRACT_ID" =~ ^C[A-Z2-7]{55}$ ]]; then
  echo "error: '$CONTRACT_ID' is not a contract id (C followed by 55 base32 characters)" >&2
  exit 1
fi
command -v stellar >/dev/null || { echo "error: the Stellar CLI (stellar) is not installed" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Generating bindings for $CONTRACT_ID on $NETWORK"
stellar contract bindings typescript \
  --network "$NETWORK" \
  --contract-id "$CONTRACT_ID" \
  --output-dir "$TMP/bindings" \
  --overwrite >/dev/null

{
  echo "// GENERATED FILE - DO NOT EDIT."
  echo "// Produced by scripts/generate-bindings.sh with \`stellar contract bindings typescript\`"
  echo "// ($(stellar --version | head -n 1 | awk '{print $1" "$2}')) from contract $CONTRACT_ID on $NETWORK."
  echo "// Regenerate instead of editing; put hand-written code in ../index.ts."
  echo
  cat "$TMP/bindings/src/index.ts"
} >"$OUT"

echo "Wrote ${OUT#"$ROOT"/}"
