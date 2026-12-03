# Architecture

## Goals

1. Make recurring payments a reusable Soroban primitive for any SEP-41 token.
2. Keep custody with the subscriber: the contract never holds funds.
3. Stay small and auditable: one contract, no admin keys, no upgrade path in v0.1.

## Non-goals (v0.1)

Fiat on/off-ramps, invoicing, proration, trials, usage-based billing, off-chain notifications. See the [roadmap](ROADMAP.md).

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
    [*] --> Active: subscribe (first period paid)
    Active --> Active: charge (when due)
    Active --> Cancelled: cancel (subscriber)
    Cancelled --> [*]
```

A plan may be deactivated by its merchant at any time. A deactivated plan accepts no new subscribers and none of its subscriptions can be charged; subscriptions remain `Active` in storage.

## Payment flow

1. `subscribe` calls `token.transfer(subscriber, merchant, amount)` under the subscriber's authorization.
2. The subscriber separately calls `token.approve(subscriber, contract, allowance, live_until_ledger)`.
3. `charge` calls `token.transfer_from(spender = contract, from = subscriber, to = merchant, amount)`. The allowance caps total exposure and expires on its own.
4. If the transfer fails, `charge` returns `PaymentFailed` and no state changes.

## Scheduling rules

- `next_charge = subscribe_time + period` at enrolment.
- On a successful charge: `next_charge += period`. If that is still in the past, the schedule resets to `now + period`. Missed periods are never back-billed.
- `charge` before `next_charge` returns `NotDue`.

## Storage layout

| Key                | Storage    | Value          | Notes                                              |
| ------------------ | ---------- | -------------- | -------------------------------------------------- |
| `PlanCount`        | instance   | `u64`          | Last issued plan id                                |
| `SubCount`         | instance   | `u64`          | Last issued subscription id                        |
| `Admin`            | instance   | `Address`      | Optional admin set by `init_admin`                 |
| `PendingAdmin`     | instance   | `Address`      | Nominated admin awaiting `accept_admin`            |
| `Paused`           | instance   | `bool`         | Emergency pause flag (`false` when unset)          |
| `AllowedToken(token)` | persistent | `bool`      | Present (`true`) only for allow-listed tokens; removed by `disallow_token`; TTL extended on read/write |
| `Plan(plan_id)`    | persistent | `Plan`         | TTL extended on read/write                         |
| `Sub(sub_id)`      | persistent | `Subscription` | TTL extended on read/write                         |
| `SubscriptionsOf(subscriber)` | persistent | `Vec<u64>`    | Ordered list of `sub_id`s for `subscriber`; TTL extended on read/write |

TTLs: threshold 15 days, extend to 30 days (in ledgers, assuming ~5s ledgers).

Keepers and users can also call the permissionless `bump_subscription(sub_id)` entrypoint to extend the TTL of both `Sub(sub_id)` and its linked `Plan(plan_id)` (plus instance storage) without modifying any stored values.

`SubscriptionsOf(subscriber)` grows linearly with the number of subscriptions created by that subscriber (both active and cancelled entries remain in creation order). `list_subscriptions(subscriber, start, limit)` reads this key, extends its TTL when present, and returns a 0-based page of up to `limit` subscription ids (or an empty list if `limit == 0` or `start` is out of range).

## Authorization model

| Function          | Auth                      | Notes                                                          |
| ----------------- | ------------------------- | -------------------------------------------------------------- |
| `init_admin`      | initial admin             | One-time setup; fails with `AdminAlreadyInitialized` thereafter |
| `nominate_admin`  | current admin             | Starts two-step admin transfer (`PendingAdmin`)                |
| `accept_admin`    | pending admin             | Completes two-step transfer and clears `PendingAdmin`          |
| `pause`           | current admin             | Blocks `create_plan`, `subscribe`, and `charge`                |
| `unpause`         | current admin             | Re-enables `create_plan`, `subscribe`, and `charge`            |
| `allow_token`     | current admin             | Adds a token to the allow-list; `TokenAlreadyAllowed` if listed |
| `disallow_token`  | current admin             | Removes a token; `TokenNotAllowed` if not listed               |
| `create_plan`     | merchant                  | Reverts with `ContractPaused` while paused and `TokenNotAllowed` for unlisted tokens |
| `deactivate_plan` | plan's merchant           | Remains allowed while paused                                   |
| `subscribe`       | subscriber                | Reverts with `ContractPaused` while paused                     |
| `cancel`          | subscription's subscriber | Always allowed, including while paused                         |
| `charge`            | none (permissionless)     | Reverts with `ContractPaused` while paused                                                       |
| `bump_subscription` | none (permissionless)     | Extends TTL on subscription and plan without modifying state; remains allowed while paused       |

`charge` is safe to leave open because the destination, amount and timing are fixed by the plan and the schedule, not by the caller. Admin control is intentionally narrow: an admin can only transfer the role in two steps (`nominate_admin` then `accept_admin`) or toggle the pause switch, and cannot custody funds, alter plans, or block `cancel`.

## Error codes

| Code | Name                      | Meaning                                                        |
| ---- | ------------------------- | -------------------------------------------------------------- |
| 1    | `InvalidAmount`           | Plan amount is zero or negative                                |
| 2    | `InvalidPeriod`           | Plan period is shorter than `MIN_PERIOD_SECS`                  |
| 3    | `PlanNotFound`            | No plan exists for the given id                                |
| 4    | `PlanInactive`            | Plan was deactivated by its merchant                           |
| 5    | `SubscriptionNotFound`    | No subscription exists for the given id                        |
| 6    | `SubscriptionNotActive`   | Subscription has already been cancelled                        |
| 7    | `NotDue`                  | Next charge timestamp has not been reached                     |
| 8    | `PaymentFailed`           | Token `transfer_from` failed (balance or allowance)            |
| 9    | `PlanAlreadyInactive`     | Plan is already deactivated                                    |
| 10   | `AdminAlreadyInitialized` | `init_admin` called after admin was already set                |
| 11   | `AdminNotInitialized`     | Admin-only operation called before `init_admin`                |
| 12   | `NoPendingAdmin`          | `accept_admin` called with no nominated pending admin          |
| 13   | `ContractPaused`          | `create_plan`, `subscribe`, or `charge` called while paused    |
| 14   | `AlreadyPaused`           | `pause` called while contract is already paused                |
| 15   | `NotPaused`               | `unpause` called while contract is not paused                  |
| 17   | `TokenNotAllowed`         | `create_plan` or `disallow_token` with a token not on the allow-list |
| 18   | `TokenAlreadyAllowed`     | `allow_token` with a token already on the allow-list           |

Code 16 is left for `ScheduleOverflow`, proposed in #49.

## Security considerations

| Risk | Mitigation / status |
| ---- | ------------------- |
| Merchant over-charging | Amount fixed in plan; one charge per period; bounded by subscriber allowance. |
| Stale approvals after cancel | `cancel` stops charges in this contract, but allowances persist on the token. Clients should revoke with `approve(..., 0, ...)`. Tracked in the backlog. |
| Malicious token contract | Plans can only use tokens the admin has put on the allow-list (see [Token allow-list](#token-allow-list)). Frontends should still show which token a plan uses. |
| Keeper griefing | Failed charges revert cleanly. No funds or state at risk. |
| Time manipulation | Uses ledger timestamp, which validators cannot skew meaningfully relative to a 1-hour minimum period. |
| Storage expiry | Entries extend TTL on use, and `bump_subscription(sub_id)` extends both a subscription and its plan without modifying values. An entry not touched for >30 days may archive and must be restored at the ledger level. |
| Upgrades / admin | None in v0.1 by design. |

### Re-entrancy

`subscribe` and `charge` call the plan's token, which can be any contract. `charge` makes that call (`transfer_from`) before it advances `next_charge`, the order that would allow double charging on platforms with re-entrant calls.

Soroban does not allow a contract to be re-entered: while `SubscriptionManager` is on the call stack, any call back into it fails in the host. The tests in `contracts/subscription-manager/src/test.rs` (`reentrant_charge_from_token_is_rejected_and_charges_once` and `token_that_aborts_on_failed_reentry_leaves_state_untouched`) use a hostile token whose `transfer_from` calls `charge` again for the same subscription:

- If the token ignores the failed re-entry and completes the transfer, the outer `charge` succeeds once: `charges` goes up by one, `next_charge` moves one period, and exactly one payment reaches the merchant.
- If the token aborts because the re-entry failed, `charge` returns `PaymentFailed` and nothing changes: the subscription, its schedule and both balances stay as they were, and the token's own writes are rolled back.

Either way a token cannot use re-entry to charge a subscription twice in one period. Tokens can still misbehave in other ways (lie about balances, refuse transfers), which is why frontends should only offer vetted tokens.
### Token allow-list

- **Default state: empty.** A fresh deployment accepts no token, so no plan can be created until an admin exists (`init_admin`) and has called `allow_token(token)` for each token merchants may use.
- **How a token becomes eligible:** the admin calls `allow_token(token)`, which stores `AllowedToken(token)` and emits `TokenAllowed`. `is_token_allowed(token)` reports the current state.
- **Removing a token:** `disallow_token(token)` deletes the entry and emits `TokenDisallowed`. Only `create_plan` checks the list, so existing plans and subscriptions in that token keep working: they can still be charged and cancelled. Merchants who want to stop them deactivate their plans.
- The list only says which token contracts plans may name; it does not change how tokens are called.

## Design decisions

- **One contract, shared by all merchants**, rather than a factory of per-merchant contracts: simpler, cheaper, easier to audit. A factory model can be explored later.
- **First payment on subscribe** so merchants get paid immediately and the subscriber's balance is verified up front.
- **Skip missed periods** to avoid surprise multi-month charges after downtime.
- **Pull model via allowance** instead of escrow: no locked funds, no custody risk.
