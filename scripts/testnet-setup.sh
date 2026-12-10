#!/usr/bin/env bash
# First-time setup for a freshly deployed subscription-manager contract.
# Usage: ./scripts/testnet-setup.sh <contract-id> <source-account> [token-contract-id] [network]
#
# 1. Refuses to continue if an admin is already set.
# 2. Calls init_admin with the source account's address.
# 3. Allow-lists the payment token (default: the native XLM asset contract).
# 4. Verifies the result.
#
# Run this immediately after deploying: until init_admin has run, anyone can claim admin.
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

# The contract itself rejects a second init_admin, but check first so we can explain.
CURRENT_ADMIN="$(invoke get_admin 2>/dev/null || true)"
CURRENT_ADMIN="${CURRENT_ADMIN//\"/}"
if [ -n "$CURRENT_ADMIN" ] && [ "$CURRENT_ADMIN" != "null" ]; then
  echo "An admin is already set ($CURRENT_ADMIN). Refusing to call init_admin." >&2
  echo "If that is not your address, redeploy and initialize immediately." >&2
  exit 1
fi

invoke init_admin --admin "$ADMIN_ADDRESS"
echo "admin initialized"

invoke allow_token --token "$TOKEN"
echo "token allowed"

FINAL_ADMIN="$(invoke get_admin)"
FINAL_ADMIN="${FINAL_ADMIN//\"/}"
if [ "$FINAL_ADMIN" != "$ADMIN_ADDRESS" ]; then
  echo "Verification failed: admin is $FINAL_ADMIN, expected $ADMIN_ADDRESS" >&2
  exit 1
fi
echo "verified: admin is $FINAL_ADMIN"
