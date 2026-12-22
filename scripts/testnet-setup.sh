#!/usr/bin/env bash
# First-time setup for a freshly deployed subscription-manager contract.
# Usage: ./scripts/testnet-setup.sh <contract-id> <source-account> [token-contract-id] [network]
#
# The admin is now set atomically by the contract's constructor at deploy
# time (see ./scripts/deploy.sh), so there is no window where anyone else
# can claim it. This script:
# 1. Verifies the deployed contract's admin matches the source account.
# 2. Allow-lists the payment token (default: the native XLM asset contract).
# 3. Verifies the result.
set -euo pipefail

ID="${1:?contract id required}"
SOURCE="${2:?source account alias required}"
TOKEN="${3:-}"
NETWORK="${4:-testnet}"

if ! command -v stellar >/dev/null 2>&1; then
  echo "stellar-cli not found on PATH" >&2
  exit 1
fi

invoke() {
  stellar contract invoke --id "$ID" --source-account "$SOURCE" --network "$NETWORK" -- "$@"
}

ADMIN_ADDRESS="$(stellar keys address "$SOURCE")"

if [ -z "$TOKEN" ]; then
  TOKEN="$(stellar contract id asset --asset native --network "$NETWORK")"
fi

echo "contract: $ID"
echo "network:  $NETWORK"
echo "admin:    $ADMIN_ADDRESS"
echo "token:    $TOKEN"

CURRENT_ADMIN="$(invoke get_admin)"
CURRENT_ADMIN="${CURRENT_ADMIN//\"/}"
if [ "$CURRENT_ADMIN" != "$ADMIN_ADDRESS" ]; then
  echo "Contract admin is $CURRENT_ADMIN, not $ADMIN_ADDRESS." >&2
  echo "Wrong source account, or wrong contract id? The admin is set once, at deployment." >&2
  exit 1
fi
echo "admin verified: $CURRENT_ADMIN"

invoke allow_token --token "$TOKEN"
echo "token allowed"

FINAL_ADMIN="$(invoke get_admin)"
FINAL_ADMIN="${FINAL_ADMIN//\"/}"
if [ "$FINAL_ADMIN" != "$ADMIN_ADDRESS" ]; then
  echo "Verification failed: admin is $FINAL_ADMIN, expected $ADMIN_ADDRESS" >&2
  exit 1
fi
echo "verified: admin is $FINAL_ADMIN"
