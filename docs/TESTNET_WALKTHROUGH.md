# Testnet walkthrough

Exercise the deployed `subscription-manager` contract on Stellar Testnet end to end: create a plan, subscribe, and trigger a charge. This uses the live testnet instance recorded in [`deployments/testnet.md`](deployments/testnet.md); no secrets are included below, only placeholders you substitute with your own values.

## Network and identities

- Network: Stellar Testnet (`Test SDF Network ; September 2015`), passed as `--network testnet` on every `stellar` CLI call below.
- Contract ID: `CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4` (`subscription-manager` v0.2.0; see `deployments/testnet.md` for the current row if a newer version has since been deployed).
- You need two funded testnet identities: one acting as the **merchant**, one as the **subscriber**. They must be different accounts, since a merchant cannot subscribe to their own plan payment flow in any special way — this walkthrough just keeps the roles clear.
- `<MERCHANT_IDENTITY>` / `<SUBSCRIBER_IDENTITY>` below are `stellar-cli` identity names (`stellar keys ...`), not raw secret keys. Never paste a secret key into a command history or a committed file.

### Create and fund the two identities (skip if you already have them)

```sh
stellar keys generate <MERCHANT_IDENTITY> --network testnet --fund
stellar keys generate <SUBSCRIBER_IDENTITY> --network testnet --fund
```

`--fund` requests testnet XLM from Friendbot for the new identity. Confirm each address if you want to double check funding:

```sh
stellar keys address <MERCHANT_IDENTITY>
stellar keys address <SUBSCRIBER_IDENTITY>
```

## 1. Choose a payment token

The live testnet instance already allow-lists the native XLM Stellar Asset Contract (SAC), so you can use that directly and skip straight to step 2. To find its contract ID again (it's deterministic per network):

```sh
stellar contract id asset --asset native --network testnet
```

If you want to use a different SEP-41 token instead, an admin must first call `allow_token` on it (see `deployments/testnet.md`'s "Required Setup" section) before `create_plan` will accept it — you will not have admin access to the shared live instance, so in practice this walkthrough assumes the already-allowed native XLM SAC, call it `<TOKEN_ID>` below.

```sh
TOKEN_ID="$(stellar contract id asset --asset native --network testnet)"
```

## 2. Create a plan

The merchant creates a plan specifying the token, the amount charged per period (in the token's smallest unit — for the native XLM SAC that's stroops, 1 XLM = 10,000,000 stroops), and the period length in seconds.

```sh
stellar contract invoke \
  --id CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 \
  --source-account <MERCHANT_IDENTITY> \
  --network testnet \
  -- create_plan \
  --merchant "$(stellar keys address <MERCHANT_IDENTITY>)" \
  --token "$TOKEN_ID" \
  --amount 10000000 \
  --period 2592000
```

`--period 2592000` is 30 days in seconds. This prints the new plan's id, e.g. `3` — substitute it as `<PLAN_ID>` in the remaining steps.

## 3. Approve the contract to pull future payments

The subscriber must grant the contract a token allowance before `charge` can later pull payments on their behalf. `subscribe_with_approval` does this and the first subscription action in one subscriber-signed call, which is simpler than approving separately then calling `subscribe`:

```sh
stellar contract invoke \
  --id CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 \
  --source-account <SUBSCRIBER_IDENTITY> \
  --network testnet \
  -- subscribe_with_approval \
  --subscriber "$(stellar keys address <SUBSCRIBER_IDENTITY>)" \
  --plan_id <PLAN_ID> \
  --allowance 100000000 \
  --live_until_ledger <LIVE_UNTIL_LEDGER>
```

- `--allowance 100000000` (10 XLM in stroops) is the total amount the contract may pull over the life of the approval — enough for 10 monthly charges of 1 XLM each in this example. Size it to however many periods you want to cover without re-approving.
- `--live_until_ledger` is the ledger sequence at which the allowance expires. Get a current ledger number and add a safety margin (e.g. a few hundred thousand ledgers, since testnet closes a ledger roughly every 5 seconds):

```sh
stellar network latest-ledger --network testnet
```

This call also pays the first period immediately out of the subscriber's balance (unless the plan has a free trial), and returns the new subscription id, e.g. `1` — substitute it as `<SUB_ID>` below.

If you'd rather approve and subscribe as two separate calls (e.g. to reuse an allowance you already granted this contract), use the token's own `approve` function directly, then call `subscribe` instead of `subscribe_with_approval`:

```sh
stellar contract invoke \
  --id "$TOKEN_ID" \
  --source-account <SUBSCRIBER_IDENTITY> \
  --network testnet \
  -- approve \
  --from "$(stellar keys address <SUBSCRIBER_IDENTITY>)" \
  --spender CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 \
  --amount 100000000 \
  --expiration_ledger <LIVE_UNTIL_LEDGER>

stellar contract invoke \
  --id CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 \
  --source-account <SUBSCRIBER_IDENTITY> \
  --network testnet \
  -- subscribe \
  --subscriber "$(stellar keys address <SUBSCRIBER_IDENTITY>)" \
  --plan_id <PLAN_ID>
```

## 4. Charge when due

`charge` is permissionless — any funded identity may call it once the subscription is due, not only the merchant or subscriber. Right after subscribing, the first period has already been paid, so `charge` will fail with `NotDue` until a full period has elapsed. To check whether it's due yet:

```sh
stellar contract invoke \
  --id CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 \
  --source-account <MERCHANT_IDENTITY> \
  --network testnet \
  -- is_due \
  --sub_id <SUB_ID>
```

Once it returns `true` (one period, e.g. 30 days for this example, after the subscription started), trigger the charge:

```sh
stellar contract invoke \
  --id CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 \
  --source-account <MERCHANT_IDENTITY> \
  --network testnet \
  -- charge \
  --sub_id <SUB_ID>
```

This pulls `amount` directly from the subscriber to the merchant via the token allowance and advances the subscription's schedule. Repeat once per period, or run a keeper bot (see `apps/keeper/`) to automate it.

## 5. Clean up (optional)

The subscriber can cancel at any time:

```sh
stellar contract invoke \
  --id CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 \
  --source-account <SUBSCRIBER_IDENTITY> \
  --network testnet \
  -- cancel \
  --sub_id <SUB_ID>
```

Cancelling does not revoke the remaining token allowance — see [`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md) for why, and how to revoke it yourself if you want to.

## Expected results

| Step | Expected result |
| ---- | ---------------- |
| `create_plan` | Returns a new plan id (`u64`), starting from whatever the contract's current plan counter is. |
| `subscribe_with_approval` | Returns a new subscription id (`u64`); the subscriber's balance drops by `amount` immediately (no free trial on this plan). |
| `is_due` (right after subscribing) | `false`. |
| `is_due` (one period later) | `true`. |
| `charge` | Succeeds once due; the merchant's balance increases by `amount` and the subscriber's allowance usage increases by the same. |
| `cancel` | The subscription's status becomes `Cancelled`; later `charge` calls on it fail with `SubscriptionNotActive`. |
