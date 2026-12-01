#!/usr/bin/env bash
# Cancel a Standing Order subscription and revoke the token allowance the
# subscriber granted to the subscription-manager contract.
#
# Usage:
#   ./scripts/revoke-allowance.sh <network> <source-account> <contract-id> <token-id> <sub-id>
#
# Example (testnet):
#   ./scripts/revoke-allowance.sh testnet alice CC35...N56D CDLZ...CYSC 7
#
# <source-account> is a stellar-cli identity alias (see `stellar keys ls`) for
# the subscriber. The script never reads or prints a secret key: signing is done
# by stellar-cli from its own key store.
#
# Optional environment variables:
#   DRY_RUN=1            simulate both calls (`--send=no`) without submitting
#   LIVE_UNTIL_LEDGER=N  `live_until_ledger` passed to `approve` (default: the
#                        latest ledger, read with `stellar ledger latest`)
#
# Soroban only allows one contract call per transaction, so the two calls are
# submitted as two transactions, one straight after the other. See
# docs/ALLOWANCE_REVOCATION.md for why and for the single-transaction options.
set -euo pipefail

NETWORK="${1:?network required (testnet|mainnet|<alias>)}"
SOURCE="${2:?source account alias required (the subscriber)}"
CONTRACT_ID="${3:?subscription-manager contract id required}"
TOKEN_ID="${4:?token contract id required (the token used by the plan)}"
SUB_ID="${5:?subscription id required}"

SEND="yes"
if [ "${DRY_RUN:-0}" = "1" ]; then
  SEND="no"
fi

SUBSCRIBER=$(stellar keys address "$SOURCE")

if [ -n "${LIVE_UNTIL_LEDGER:-}" ]; then
  EXPIRY="$LIVE_UNTIL_LEDGER"
else
  EXPIRY=$(stellar ledger latest --network "$NETWORK" | awk '/^Sequence:/ {print $2}')
  if [ -z "$EXPIRY" ]; then
    echo "Could not read the latest ledger; set LIVE_UNTIL_LEDGER and retry" >&2
    exit 1
  fi
fi

echo "1/2 cancel(sub_id=$SUB_ID) on $CONTRACT_ID"
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account "$SOURCE" \
  --network "$NETWORK" \
  --send "$SEND" \
  -- cancel --sub_id "$SUB_ID"

echo "2/2 approve(from=$SUBSCRIBER, spender=$CONTRACT_ID, amount=0, live_until_ledger=$EXPIRY) on $TOKEN_ID"
stellar contract invoke \
  --id "$TOKEN_ID" \
  --source-account "$SOURCE" \
  --network "$NETWORK" \
  --send "$SEND" \
  -- approve \
  --from "$SUBSCRIBER" \
  --spender "$CONTRACT_ID" \
  --amount 0 \
  --live_until_ledger "$EXPIRY"

if [ "$SEND" = "yes" ]; then
  echo "Done: subscription $SUB_ID is cancelled and the allowance for $CONTRACT_ID is 0."
  echo "Check with: stellar contract invoke --id $TOKEN_ID --source-account $SOURCE --network $NETWORK --send no -- allowance --from $SUBSCRIBER --spender $CONTRACT_ID"
else
  echo "Dry run only: nothing was submitted."
fi
