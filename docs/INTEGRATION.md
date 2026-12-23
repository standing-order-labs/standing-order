# Merchant integration guide

A walkthrough for accepting recurring payments with the `subscription-manager` contract: create a plan,
have a subscriber approve and subscribe, run a keeper to collect due charges, and cancel.

> **Status:** `subscription-manager` is `v0.3.0`, a hardened **testnet** release. It has **not been
> audited**. Do not use it with real funds, and do not deploy it, or rely on it, in production.

For the full function-by-function reference instead of a walkthrough, see [`API.md`](API.md).

## Prerequisites

- [`stellar-cli`](https://developers.stellar.org/docs/tools/developer-tools/cli/stellar-cli) installed.
- Two funded testnet identities: one acting as the merchant, one acting as the subscriber.

  ```bash
  stellar keys generate merchant --network testnet --fund
  stellar keys generate subscriber --network testnet --fund
  ```

- The deployed contract id for `subscription-manager`. The current testnet instance, from
  [`deployments/testnet.md`](deployments/testnet.md):

  ```text
  CONTRACT_ID=CCBRIU3PTRLFZIE7FH2FNEW4L4TXZUIZZYDIC4WY67NT6ECLVGFOO25I
  ```

  The commands below assume that id is exported as `$CONTRACT_ID`; substitute your own deployment's id if
  you deployed a fresh instance.

## The allow-listed token requirement

`create_plan` rejects any token that is not on the contract's admin-managed allow-list
(`Error::TokenNotAllowed`). The current testnet instance already allow-lists native XLM:

```text
TOKEN_ID=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC   # native XLM SAC on testnet
```

If you need a different token allow-listed (for example a custom SEP-41 asset, or your own fresh
deployment with nothing allow-listed yet), only the contract's admin can do this — see
[`deployments/testnet.md`](deployments/testnet.md#required-setup-after-deployment) for `allow_token`, or
ask the admin of an existing deployment to run it for you. This guide assumes the token you want to use is
already allowed.

## 1. Merchant: create a plan

```bash
stellar contract invoke --id "$CONTRACT_ID" --source-account merchant --network testnet -- \
  create_plan --merchant merchant --token "$TOKEN_ID" --amount 10000000 --period 2592000
```

`amount` is in the token's smallest unit (for native XLM, stroops — `10000000` is 1 XLM). `period` is in
seconds (`2592000` is 30 days) and must be between one hour and ten years
(`MIN_PERIOD_SECS`/`MAX_PERIOD_SECS` in `lib.rs`). The call returns the new `plan_id`; note it down, it is
needed for every later step.

```text
PLAN_ID=<printed plan id>
```

## 2. Subscriber: approve and subscribe

Two ways to do this, both signed by the subscriber:

**Recommended — one call, one authorization:** `subscribe_with_approval` grants the token allowance and
subscribes in the same transaction.

```bash
LIVE_UNTIL_LEDGER=$(( $(stellar ledger latest --network testnet | grep -o '[0-9]*') + 6312000 ))  # ~1 year of 5s ledgers

stellar contract invoke --id "$CONTRACT_ID" --source-account subscriber --network testnet -- \
  subscribe_with_approval --subscriber subscriber --plan_id "$PLAN_ID" \
  --allowance 120000000 --live_until_ledger "$LIVE_UNTIL_LEDGER"
```

`allowance` is the total this contract may ever pull via `charge` under this one approval — size it for
however many future periods you are comfortable pre-authorizing (`120000000` stroops here covers twelve
30-day periods of the 1 XLM plan above), not an unlimited approval.

**Alternative — two calls:** approve the token directly, then call the plain `subscribe`.

```bash
stellar contract invoke --id "$TOKEN_ID" --source-account subscriber --network testnet -- \
  approve --from subscriber --spender "$CONTRACT_ID" --amount 120000000 --expiration_ledger "$LIVE_UNTIL_LEDGER"

stellar contract invoke --id "$CONTRACT_ID" --source-account subscriber --network testnet -- \
  subscribe --subscriber subscriber --plan_id "$PLAN_ID"
```

Either path pays the first period immediately and directly to the merchant (unless the plan has a free
trial, set via `set_trial_period`, in which case the first charge becomes due only once the trial ends).
The call returns the new `sub_id`; note it down.

```text
SUB_ID=<printed subscription id>
```

## 3. Running a keeper

`charge` is permissionless: anyone can call it once a subscription is due, and multiple keepers running
against the same subscriptions is safe (see [`apps/keeper/README.md`](../apps/keeper/README.md#running-more-than-one-keeper)
if that section exists on the version you have checked out). The repository ships a TypeScript keeper in
[`apps/keeper/`](../apps/keeper/README.md):

```bash
cp apps/keeper/.env.example apps/keeper/.env
# edit apps/keeper/.env:
#   STELLAR_RPC_URL=https://soroban-testnet.stellar.org
#   NETWORK_PASSPHRASE=Test SDF Network ; September 2015
#   CONTRACT_ID=<your contract id>
#   KEEPER_SECRET=<a funded testnet secret that only pays transaction fees>

npm install
DRY_RUN=true npm run once -w apps/keeper   # log due subscriptions, send nothing
npm run dev -w apps/keeper                 # poll continuously
```

The keeper never holds subscriber funds; its account only pays the fee for each `charge` transaction. See
`apps/keeper/README.md` for Docker, cron and systemd deployment options, and for how it recovers from a
restart without missing or double-processing events.

You can also charge a single subscription by hand once it is due, without running the keeper at all:

```bash
stellar contract invoke --id "$CONTRACT_ID" --source-account merchant --network testnet --send no -- \
  is_due --sub_id "$SUB_ID"   # check first; charge is a no-op (NotDue) if this is false

stellar contract invoke --id "$CONTRACT_ID" --source-account merchant --network testnet -- \
  charge --sub_id "$SUB_ID"
```

Any account can submit the `charge` transaction — it does not have to be the merchant's.

## 4. Cancelling

```bash
stellar contract invoke --id "$CONTRACT_ID" --source-account subscriber --network testnet -- \
  cancel --sub_id "$SUB_ID"
```

`cancel` works even while the contract is paused, and stops all future charges immediately
(`charge` returns `SubscriptionNotActive` afterwards). It does **not** revoke the subscriber's token
allowance by itself — that allowance stays in the token contract until it expires or is explicitly set
back to zero. If the subscriber has no other active subscriptions in the same token, revoke it as a
follow-up step; see [`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md) for exactly why this is a second
transaction, not part of `cancel`, and for a ready-to-run script
([`scripts/revoke-allowance.sh`](../scripts/revoke-allowance.sh)) that does both steps in order.

## Notes on these commands

The commands above are grounded in the real contract call signatures (`lib.rs`), the real deployed testnet
contract id and allow-listed token (`docs/deployments/testnet.md`), and the real keeper setup instructions
(`apps/keeper/README.md`) — not invented. They were not, however, freshly re-executed against testnet in
the session that wrote this guide; if you hit a mismatch, the contract's own `--help` output
(`stellar contract invoke --id "$CONTRACT_ID" -- --help`) is the ground truth, and please open an issue
describing the discrepancy.
