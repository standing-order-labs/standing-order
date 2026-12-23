# Stellar CLI cheat sheet

These examples use consistent shell placeholders. Set them for the network you
are inspecting; read-only calls use `--send=no` and do not submit a
transaction. The examples target the testnet deployment, but the same commands
work on another network when `NETWORK`, `RPC_URL`, and `CONTRACT_ID` are
changed.

```bash
export CONTRACT_ID=<CONTRACT_ID>
export NETWORK=testnet
export RPC_URL=https://soroban-testnet.stellar.org
export SOURCE=<SOURCE_IDENTITY>
export ADMIN=<ADMIN_ADDRESS>
export MERCHANT=<MERCHANT_ADDRESS>
export SUBSCRIBER=<SUBSCRIBER_ADDRESS>
export TOKEN=<TOKEN_CONTRACT_ID>
export PLAN_ID=1
export SUB_ID=1
export NEW_MERCHANT=<NEW_MERCHANT_ADDRESS>
export METADATA_HASH=<32_BYTE_HEX_HASH>
export ALLOWANCE=<FINITE_TOTAL_IN_SMALLEST_UNITS>
export LIVE_UNTIL_LEDGER=<FUTURE_LEDGER>
export START=0
export LIMIT=25
export NETWORK_ARGS="--network $NETWORK --rpc-url $RPC_URL"
```

The CLI resolves `<SOURCE_IDENTITY>` through `stellar keys`; `<ADMIN_ADDRESS>`
and the other address placeholders are public Stellar addresses. Add
`--network-passphrase` when using a private network with a custom passphrase.

## Admin

```bash
# The admin is set by the constructor at deployment (see scripts/deploy.sh).
# Start and accept a two-step admin transfer.
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- nominate_admin --new_admin "$ADMIN"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- accept_admin
# Pause and resume new plans, subscriptions and charges.
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- pause
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- unpause
# Manage the token allow-list.
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- allow_token --token "$TOKEN"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- disallow_token --token "$TOKEN"
```

## Merchant and subscriber writes

```bash
# Create a 30-day plan (amount is in the token's smallest unit).
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- create_plan \
  --merchant "$MERCHANT" --token "$TOKEN" --amount 10000000 --period 2592000
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- set_trial_period \
  --plan_id "$PLAN_ID" --trial_period 604800
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- set_max_subscribers \
  --plan_id "$PLAN_ID" --max_subscribers 100
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- set_plan_metadata_hash \
  --plan_id "$PLAN_ID" --hash "$METADATA_HASH"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- deactivate_plan --plan_id "$PLAN_ID"
# Move a plan to a new merchant in two steps, or withdraw the nomination.
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- nominate_merchant \
  --plan_id "$PLAN_ID" --new_merchant "$NEW_MERCHANT"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- accept_merchant --plan_id "$PLAN_ID"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- cancel_merchant_nomination --plan_id "$PLAN_ID"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- subscribe \
  --subscriber "$SUBSCRIBER" --plan_id "$PLAN_ID"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- subscribe_with_approval \
  --subscriber "$SUBSCRIBER" --plan_id "$PLAN_ID" \
  --allowance "$ALLOWANCE" --live_until_ledger "$LIVE_UNTIL_LEDGER"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- cancel --sub_id "$SUB_ID"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- cancel_many \
  --subscriber "$SUBSCRIBER" --sub_ids "[\"$SUB_ID\"]"
```

Before a non-trial subscription, the subscriber must approve the contract at
the token contract. `charge` is permissionless; the caller only needs a funded
source account for the transaction fee:

```bash
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- charge --sub_id "$SUB_ID"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- charge_many --sub_ids "[\"$SUB_ID\"]"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" $NETWORK_ARGS -- bump_subscription --sub_id "$SUB_ID"
```

## Read-only views

```bash
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- get_plan --plan_id "$PLAN_ID"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- get_plan_metadata_hash --plan_id "$PLAN_ID"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- get_pending_merchant --plan_id "$PLAN_ID"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- get_subscription --sub_id "$SUB_ID"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- get_subscription_status --sub_id "$SUB_ID"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- plan_count
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- subscription_count
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- active_subscriber_count --plan_id "$PLAN_ID"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- list_subscriptions \
  --subscriber "$SUBSCRIBER" --start "$START" --limit "$LIMIT"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- list_plans \
  --merchant "$MERCHANT" --start "$START" --limit "$LIMIT"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- is_due --sub_id "$SUB_ID"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- get_admin
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- get_pending_admin
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- is_paused
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- is_token_allowed --token "$TOKEN"
stellar contract invoke --id "$CONTRACT_ID" $NETWORK_ARGS --send=no -- version
```

Read-only calls can be run against the recorded testnet contract before a
write is prepared. Always inspect the network and contract ID in the command
output; never paste a mainnet source identity into a testnet command.
