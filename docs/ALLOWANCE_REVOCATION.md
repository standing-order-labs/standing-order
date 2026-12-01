# Revoking the token allowance when cancelling

`cancel(sub_id)` stops the subscription-manager contract from charging a subscription again. It does **not** touch the token allowance the subscriber granted when they subscribed. That allowance lives in the token contract, and until it expires the subscription-manager contract is still allowed to spend up to that amount from the subscriber's balance.

The contract will not use it: `charge` returns `SubscriptionNotActive` for a cancelled subscription. A leftover allowance is still authorization the subscriber no longer needs. If the subscriber has other active subscriptions on the same contract and token, they all draw from that **one** shared allowance. Clients should therefore revoke it as part of the cancel flow, unless the subscriber still has other active subscriptions paid in the same token.

## The flow

Two calls, in this order, both signed by the subscriber:

| Step | Contract | Call | Effect |
| ---- | -------- | ---- | ------ |
| 1 | subscription-manager | `cancel(sub_id)` | Subscription status becomes `Cancelled`; emits `Cancelled { sub_id }`. |
| 2 | the plan's token (SEP-41) | `approve(from = subscriber, spender = <subscription-manager>, amount = 0, live_until_ledger)` | Allowance for the contract becomes `0`; emits the token's `approve` event. |

Cancelling first means the subscription is already inactive when the allowance goes away, so a keeper racing the two calls sees `SubscriptionNotActive` rather than `PaymentFailed`. Both calls are safe to repeat. A second `cancel` returns `SubscriptionNotActive` and changes nothing, and a second `approve(..., 0, ...)` leaves the allowance at `0`.

`live_until_ledger` is the ledger the (zero) allowance would expire at. The Stellar Asset Contract accepts any value when `amount` is `0`. Passing the current ledger sequence works for every SEP-41 token, so use that.

The token address is the `token` field of the plan: `get_subscription(sub_id).plan_id` → `get_plan(plan_id).token`.

## Why this is two transactions, not one

A Stellar transaction that calls a Soroban contract may contain **exactly one** `InvokeHostFunction` operation. `cancel` and `approve` are calls to two different contracts, so a client cannot put both into a single transaction.

What clients can do:

- **Submit the two transactions back to back** (what the example script does). The subscriber signs both, and the second is only sent if the first succeeded. If the second fails, for example on a network error, re-running it is harmless.
- **Use a dedicated router contract** that calls both in one invocation. This would need its own audit and is out of scope here: the subscription-manager contract does not change its cancellation behaviour.

## Example script

[`scripts/revoke-allowance.sh`](../scripts/revoke-allowance.sh) runs the two calls with `stellar-cli`:

```bash
./scripts/revoke-allowance.sh <network> <source-account> <contract-id> <token-id> <sub-id>

# e.g. against the testnet deployment, as the identity "alice":
./scripts/revoke-allowance.sh testnet alice \
  CC35ZGUDYXYVX3JLP4WK5SS4WTTY45ZLI6V53YY7DFOTJACCK5BTN56D \
  CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC \
  7
```

Inputs:

| Argument | Meaning |
| -------- | ------- |
| `network` | A `stellar-cli` network name or alias (`testnet`, `mainnet`, ...). |
| `source-account` | The subscriber's `stellar-cli` identity alias (`stellar keys ls`). Signing happens inside `stellar-cli`, and the script never reads, takes or prints a secret key. |
| `contract-id` | The subscription-manager contract the allowance was granted to. |
| `token-id` | The plan's token contract (`CDLZ...CYSC` is native XLM on testnet). |
| `sub-id` | The subscription to cancel. It must belong to `source-account`. |

Optional environment variables:

- `DRY_RUN=1` simulates both calls (`--send=no`) and submits nothing.
- `LIVE_UNTIL_LEDGER=<n>` overrides the `live_until_ledger` passed to `approve`. By default the script reads the latest ledger with `stellar ledger latest`.

Expected result: two submitted transactions (`Cancelled` event, then the token's `approve` event with `amount: "0"`), followed by:

```text
Done: subscription 7 is cancelled and the allowance for CC35...N56D is 0.
```

Check it yourself:

```bash
stellar contract invoke --id <token-id> --source-account <alias> --network testnet --send no \
  -- allowance --from <subscriber-address> --spender <contract-id>
# "0"
stellar contract invoke --id <contract-id> --source-account <alias> --network testnet --send no \
  -- get_subscription --sub_id <sub-id>
# {..., "status":"Cancelled", ...}
```

If step 1 fails (unknown id, already cancelled, not your subscription), the script stops before step 2. If you only want to revoke the allowance for a subscription that is already cancelled, run the `approve` call from step 2 directly.

> The token argument name above is the one the Stellar Asset Contract uses (`live_until_ledger`). A custom SEP-41 token may name it differently. Check with `stellar contract invoke --id <token-id> -- approve --help`.
