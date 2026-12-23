# Subscriber guide

Standing Order uses a pull-based allowance. You keep custody of your tokens and
authorize the `subscription-manager` contract to pull only the amount you choose
from the token contract. The subscription contract does not hold a subscriber
balance. A keeper, merchant, subscriber or other account may submit a due charge,
but it cannot change the plan's token, amount, merchant or schedule.

This guide uses Stellar Testnet and the deployed contract recorded in
[`deployments/testnet.md`](deployments/testnet.md). It is a safety walkthrough,
not a recommendation to use unaudited software with real funds. Replace every
placeholder before signing and inspect the transaction in your wallet.

## Before you approve anything

Check the following values from the merchant's plan and the wallet prompt:

- **Contract ID:** it must be the intended `subscription-manager` deployment.
- **Token:** verify the token contract and issuer. The contract accepts SEP-41
  tokens that the deployment admin has allow-listed.
- **Amount:** `create_plan` stores the amount in the token's smallest unit. Confirm
  the token decimals and the human-readable equivalent.
- **Period:** this is seconds between due charges. Confirm the cadence and whether
  the plan has a free trial.
- **Allowance:** choose a finite total that covers only the periods you intend.
  Never grant an unlimited allowance.
- **Wallet and network:** use the expected subscriber account on Stellar Testnet,
  and review the source account, fee and operations before signing.

The first period is normally paid during `subscribe`; a plan with a non-zero trial
does not move funds until the trial ends. A successful charge skips missed periods
and charges one period, rather than back-billing every missed period.

## Subscribe with one approval

Set up two funded Testnet identities if needed. A Friendbot-funded account is
appropriate for this walkthrough:

```sh
stellar keys generate <SUBSCRIBER_IDENTITY> --network testnet --fund
stellar keys address <SUBSCRIBER_IDENTITY>
stellar network latest-ledger --network testnet
```

Use the live contract ID from [`deployments/testnet.md`](deployments/testnet.md),
the plan ID supplied by the merchant, and a finite allowance. `live_until_ledger`
is the token allowance expiry, not a subscription end date.

```sh
CONTRACT_ID="CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4"
SUBSCRIBER="$(stellar keys address <SUBSCRIBER_IDENTITY>)"

stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account <SUBSCRIBER_IDENTITY> \
  --network testnet \
  -- subscribe_with_approval \
  --subscriber "$SUBSCRIBER" \
  --plan_id <PLAN_ID> \
  --allowance <FINITE_TOTAL_IN_SMALLEST_UNITS> \
  --live_until_ledger <FUTURE_LEDGER>
```

The returned value is the new subscription ID. Record it with the transaction
hash. To use two separate transactions instead, call the token's SEP-41
`approve(from, spender, amount, expiration_ledger)` first, then call:

```sh
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account <SUBSCRIBER_IDENTITY> \
  --network testnet \
  -- subscribe \
  --subscriber "$SUBSCRIBER" \
  --plan_id <PLAN_ID>
```

## Check status and due time

Both reads are permissionless and do not sign or move funds:

```sh
stellar contract invoke --id "$CONTRACT_ID" --network testnet --send no -- \
  get_subscription --sub_id <SUB_ID>

stellar contract invoke --id "$CONTRACT_ID" --network testnet --send no -- \
  get_subscription_status --sub_id <SUB_ID>

stellar contract invoke --id "$CONTRACT_ID" --network testnet --send no -- \
  is_due --sub_id <SUB_ID>
```

`get_subscription` gives the stored subscriber, plan, status, charge count and
next charge timestamp. `is_due` answers whether the current pause, status and
time checks permit `charge`; it does not prove that the subscriber still has
enough balance or allowance. `get_plan` can be used to re-check the token,
merchant, amount and period for the subscription's plan.

## Cancel and stop future charges

Cancel from the subscriber account:

```sh
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account <SUBSCRIBER_IDENTITY> \
  --network testnet \
  -- cancel --sub_id <SUB_ID>
```

`cancel` works even while the contract is paused and is safe to retry only until
the first successful cancellation; a second call reports
`SubscriptionNotActive`. Cancellation stops this contract's future charges but
does **not** revoke the token allowance. Follow
[`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md) to approve zero for the same
contract and token. If other active subscriptions share that token allowance,
do not revoke it until those subscriptions are handled.

## What to do when a charge fails

`charge` returns `PaymentFailed` when the token rejects `transfer_from`, commonly
because the balance or allowance is too low or expired. The subscription remains
active and its schedule does not advance. Add balance or renew the finite
allowance, then a keeper can call `charge` once `is_due` is true. A charge is
permissionless; the caller pays the Stellar transaction fee, not the subscriber
unless the subscriber submits it themselves.

## Safety checklist

Before every approval or renewal, verify the contract ID, token and issuer,
smallest-unit amount, period, finite allowance, expiry ledger, subscriber address,
network passphrase and wallet transaction fee. Keep the transaction hash and
subscription ID. Re-read `get_subscription` after a write and use the event
shapes in [`EVENT_SCHEMA.md`](EVENT_SCHEMA.md) when monitoring activity.
