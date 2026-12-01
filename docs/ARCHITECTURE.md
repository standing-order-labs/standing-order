# Architecture

## Goals

1. Make recurring payments a reusable Soroban primitive for any SEP-41 token.
2. Keep custody with the subscriber: the contract never holds funds.
3. Stay small and auditable: one contract, no admin keys, no upgrade path in v0.1.

## Non-goals (v0.1)

Fiat on/off-ramps, invoicing, proration, first-period discounts, usage-based billing, off-chain notifications. See the [roadmap](ROADMAP.md).

## Components

```mermaid
flowchart LR
    M[Merchant] -->|create_plan| SM[subscription-manager]
    S[Subscriber] -->|approve| T[SEP-41 token]
    S -->|subscribe / cancel| SM
    K[Keeper - anyone] -->|charge| SM
    SM -->|transfer / transfer_from| T
    T -->|funds| M
```

| Component              | Role                                                           |
| ---------------------- | -------------------------------------------------------------- |
| `subscription-manager` | Stores plans and subscriptions, enforces schedule and status.  |
| SEP-41 token           | Holds balances and allowances; executes the actual payment.    |
| Keeper (off-chain)     | Optional bot that calls `charge`. Not trusted; no privileges.  |

## Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Active: subscribe (first period paid, or free trial started)
    Active --> Active: charge (when due)
    Active --> Cancelled: cancel (subscriber)
    Cancelled --> [*]
```

A plan may be deactivated by its merchant at any time. A deactivated plan accepts no new subscribers and none of its subscriptions can be charged; subscriptions remain `Active` in storage.

## Payment flow

1. `subscribe` calls `token.transfer(subscriber, merchant, amount)` under the subscriber's authorization. If the plan has a free trial, `subscribe` moves no funds and the first payment is pulled by `charge` when the trial ends.
2. The subscriber separately calls `token.approve(subscriber, contract, allowance, live_until_ledger)`.
3. `charge` calls `token.transfer_from(spender = contract, from = subscriber, to = merchant, amount)`. The allowance caps total exposure and expires on its own.
4. If the transfer fails, `charge` returns `PaymentFailed` and no state changes.

## Scheduling rules

- Without a trial (`trial_period == 0`, the default): the first period is paid on `subscribe`, so `charges = 1` and `next_charge = subscribe_time + period` at enrolment.
- With a trial (`trial_period > 0`): nothing is paid on `subscribe`, so `charges = 0` and `next_charge = subscribe_time + trial_period`. The first payment is due at exactly that timestamp (`charge` one second earlier returns `NotDue`), and after it the subscription follows the normal `period` schedule.
- Cancelling during the trial means nothing is ever charged.
- The merchant sets the trial with `set_trial_period(plan_id, trial_period)` (`0` removes it). It applies to new subscriptions only; existing subscriptions keep the schedule they were created with.
- On a successful charge: `next_charge += period`. If that is still in the past, the schedule resets to `now + period`. Missed periods are never back-billed.
- `charge` before `next_charge` returns `NotDue`.

## Storage layout

| Key                          | Storage    | Value          | Notes                                                               |
| ---------------------------- | ---------- | -------------- | ------------------------------------------------------------------- |
| `PlanCount`                  | instance   | `u64`          | Last issued plan id                                                 |
| `SubCount`                   | instance   | `u64`          | Last issued subscription id                                         |
| `Plan(plan_id)`              | persistent | `Plan`         | TTL extended on read/write                                          |
| `Sub(sub_id)`                | persistent | `Subscription` | TTL extended on read/write                                          |
| `SubscriptionsOf(subscriber)` | persistent | `Vec<u64>`    | Ordered list of `sub_id`s for `subscriber`; TTL extended on read/write |

TTLs: threshold 15 days, extend to 30 days (in ledgers, assuming ~5s ledgers).

Keepers and users can also call the permissionless `bump_subscription(sub_id)` entrypoint to extend the TTL of both `Sub(sub_id)` and its linked `Plan(plan_id)` (plus instance storage) without modifying any stored values.

`SubscriptionsOf(subscriber)` grows linearly with the number of subscriptions created by that subscriber (both active and cancelled entries remain in creation order). `list_subscriptions(subscriber, start, limit)` reads this key, extends its TTL when present, and returns a 0-based page of up to `limit` subscription ids (or an empty list if `limit == 0` or `start` is out of range).

## Authorization model

| Function            | Auth                      |
| ------------------- | ------------------------- |
| `create_plan`       | merchant                  |
| `deactivate_plan`   | plan's merchant           |
| `subscribe`         | subscriber                |
| `cancel`            | subscription's subscriber |
| `charge`            | none (permissionless)     |
| `bump_subscription` | none (permissionless)     |

`charge` is safe to leave open because the destination, amount and timing are fixed by the plan and the schedule, not by the caller.

## Security considerations

| Risk | Mitigation / status |
| ---- | ------------------- |
| Merchant over-charging | Amount fixed in plan; one charge per period; bounded by subscriber allowance. |
| Stale approvals after cancel | `cancel` stops charges in this contract, but allowances persist on the token. Clients should revoke with `approve(..., 0, ...)`. Tracked in the backlog. |
| Malicious token contract | A merchant can set any token address. Frontends must only offer vetted tokens. Allow-listing is on the roadmap. |
| Keeper griefing | Failed charges revert cleanly. No funds or state at risk. |
| Time manipulation | Uses ledger timestamp, which validators cannot skew meaningfully relative to a 1-hour minimum period. |
| Storage expiry | Entries extend TTL on use, and `bump_subscription(sub_id)` extends both a subscription and its plan without modifying values. An entry not touched for >30 days may archive and must be restored at the ledger level. |
| Upgrades / admin | None in v0.1 by design. |

## Design decisions

- **One contract, shared by all merchants**, rather than a factory of per-merchant contracts: simpler, cheaper, easier to audit. A factory model can be explored later.
- **First payment on subscribe** so merchants get paid immediately and the subscriber's balance is verified up front. Plans with a free trial are the exception: the balance is first checked when the trial ends, so subscribers must keep the allowance and funds in place until then.
- **Skip missed periods** to avoid surprise multi-month charges after downtime.
- **Pull model via allowance** instead of escrow: no locked funds, no custody risk.
