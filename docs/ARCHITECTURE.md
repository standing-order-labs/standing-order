# Architecture

See the [authorization matrix](AUTHORIZATION.md) for every public function's
required authorizer, pause behavior, errors, and events.

## Goals

1. Make recurring payments a reusable Soroban primitive for any SEP-41 token.
2. Keep custody with the subscriber: the contract never holds funds.
3. Stay small and auditable: one contract, a narrowly scoped admin role, and no upgrade path in v0.2.

## Non-goals (v0.2)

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

`get_subscription_status(sub_id)` is a read-only, computed view and does not change the stored `Subscription.status`:

- `Cancelled` means the subscription has been cancelled.
- `Paused` means the contract is paused or the subscription's plan is inactive.
- `Due` means the plan is active, the contract is not paused, and the ledger timestamp has reached `next_charge`.
- `Active` means the subscription is active but not yet due.
- An unknown subscription id returns `SubscriptionNotFound`.
- If the linked plan record is unavailable, the view returns `PlanNotFound`.

An active plan can also be handed to a new merchant through a two-step transfer (see [Plan ownership transfer](#plan-ownership-transfer)).

## Subscriber cap

A merchant can limit how many **active** subscriptions a plan accepts with `set_max_subscribers(plan_id, Some(n))` (merchant authorization; the plan must be active). `None` removes the cap.

- **Default:** new plans have `max_subscribers = None`, i.e. no cap.
- **Enforcement:** `subscribe` fails with `PlanFull` (error code `16`) when the plan already has `n` active subscriptions. The check runs before any funds move.
- **Counting:** the contract keeps an `ActiveSubs(plan_id)` counter in persistent storage (`u32`, TTL extended on read/write like `Plan`). `subscribe` increments it and `cancel` decrements it, so cancelling frees a slot. `active_subscriber_count(plan_id)` exposes it (see [Active subscriber count](#active-subscriber-count)).
- **Lowering the cap** below the current count never cancels anyone. Existing subscriptions keep being charged; new subscriptions are refused until enough subscribers cancel.
- Changes emit a `MaxSubscribersSet { plan_id, max_subscribers }` event.

## Active subscriber count

`active_subscriber_count(plan_id)` is a read-only function that returns how many `Active` subscriptions a plan has. Merchants, frontends and the subscriber cap all use the same number.

- It reads the `ActiveSubs(plan_id)` counter that the subscriber cap already keeps, so there is no second copy of the count to fall out of sync.
- `subscribe` and `subscribe_with_approval` raise it by one when the subscription is created. A subscribe that fails (for example because the first payment fails) leaves it unchanged.
- `cancel` lowers it by one, and `cancel_many` lowers it by one for each cancelled id. Cancelling also works while the contract is paused, and the count follows.
- Cancelled subscriptions are never counted. A second `cancel` of the same subscription fails with `SubscriptionNotActive` and does not lower the count again.
- `charge`, `pause`, `deactivate_plan` and a plan ownership transfer do not change it. A deactivated plan's subscriptions stay `Active` in storage until each subscriber cancels, so they are still counted.
- An unknown plan id returns `0`.

## Duplicate active subscriptions

Each subscriber can have one active subscription for a given plan. Before collecting
payment, `subscribe` checks the persistent
`ActiveSubscription(subscriber, plan_id)` index. If an active entry exists, the
call returns `DuplicateActiveSubscription` (error code `20`).

The restriction is scoped to the exact subscriber/plan pair, so a subscriber can
still subscribe to other plans. `cancel` removes the index entry, allowing the
subscriber to subscribe to that plan again.

## Self-subscription

A plan's current merchant cannot subscribe to their own plan (decision record:
[ADR 0010](adr/0010-reject-self-subscription.md)). Both `subscribe` and
`subscribe_with_approval` check `subscriber == plan.merchant` before any token
approval, token transfer, or state write, and fail with `SelfSubscription`
(error code `25`).

- Free-trial plans enforce the same check on `subscribe` and
  `subscribe_with_approval`.
- An account that owns one plan can still subscribe to plans owned by other
  merchants.
- After a plan ownership transfer (`accept_merchant`), the restriction follows
  the new `plan.merchant`, so the previous merchant may subscribe and the new
  merchant may not. Existing subscriptions held by the nominee prior to
  acceptance stay active and can still be cancelled, though re-subscribing
  while owning the plan is rejected.

## Payment flow

See [FLOWS.md](FLOWS.md) for sequence diagrams of subscribe, charge, cancel and pause/resume.

1. `subscribe` calls `token.transfer(subscriber, merchant, amount)` under the subscriber's authorization. If the plan has a free trial, `subscribe` moves no funds and the first payment is pulled by `charge` when the trial ends.
2. Clients can instead call `subscribe_with_approval(subscriber, plan_id, allowance, live_until_ledger)`. Under that one subscriber authorization tree, the contract invokes `token.approve(subscriber, contract, allowance, live_until_ledger)` and then completes the subscription.
3. `allowance` is the total future amount the contract may pull through `charge`, in the token's smallest unit. It does not include the immediately paid first period and must be deliberately bounded; clients must not use an unlimited approval. `live_until_ledger` is an absolute ledger sequence chosen to cover the intended charge window.
4. Clients that use `subscribe` retain the separate `token.approve(subscriber, contract, allowance, live_until_ledger)` flow.
5. `charge` calls `token.transfer_from(spender = contract, from = subscriber, to = merchant, amount)`. The allowance caps total exposure and expires on its own.
6. If either token action in the combined flow fails, the invocation rolls back: no approval or subscription state is retained. If a later `charge` fails, it returns `PaymentFailed` and no subscription state changes.

## Batch charges

Keepers can call `charge_many(sub_ids)` to attempt up to
`MAX_CHARGE_MANY = 25` subscriptions in one invocation. A request with more
than 25 ids returns `BatchTooLarge` before any charge is attempted.

For an in-bound batch, the return value contains one `ChargeManyResult` for
each supplied id in the same order:

| Field | Type | Meaning |
| --- | --- | --- |
| `sub_id` | `u64` | The supplied subscription id. |
| `error` | `Option<u32>` | `None` when this item charged successfully; otherwise the numeric `Error` code that caused it to be skipped. |

A not-due, missing, inactive, paused, or payment-failing item does not prevent
later items from being attempted. Each item retains the same state semantics as
a standalone `charge`: only successful items move funds and advance their
schedules.

## Batch cancels

A subscriber can cancel several of their subscriptions in one transaction with
`cancel_many(subscriber, sub_ids)`, up to `MAX_CANCEL_MANY = 25` ids. It needs
the subscriber's authorization once.

- **All or nothing.** Every id is checked before anything is written. If any id
  is unknown (`SubscriptionNotFound`), belongs to another subscriber
  (`SubscriberMismatch`, code `22`), is already cancelled or appears twice in
  the list (`SubscriptionNotActive`), the call fails and no subscription is
  cancelled.
- **Bounded.** A list with more than 25 ids returns `BatchTooLarge` before any
  id is read.
- **Same effect as `cancel`.** Each cancelled subscription changes exactly as
  it would under `cancel`: its status becomes `Cancelled`, its
  `ActiveSubscription` entry is removed, the plan's active count drops by one,
  and a normal `Cancelled` event is emitted, in list order.
- **Works while paused**, like `cancel`.
- An empty list succeeds and changes nothing.

## Plan ownership transfer

A merchant can hand an active plan to another account in two steps (decision
record: [ADR 0009](adr/0009-two-step-plan-transfer.md)):

1. The current merchant calls `nominate_merchant(plan_id, new_merchant)`. This
   stores `PendingMerchant(plan_id)` and emits `MerchantNominated`. Nominating
   again replaces the pending nominee; `cancel_merchant_nomination(plan_id)`
   withdraws it and emits `MerchantNominationCancelled`.
2. The nominee calls `accept_merchant(plan_id)`. The plan's `merchant` becomes
   the nominee, the plan moves from the old merchant's `PlansOf` index to the
   end of the new merchant's, the nomination is cleared, and `PlanTransferred
   { from, to }` is emitted.

What changes and what does not:

- The plan's token, amount, period, trial, cap and active flag are unchanged,
  and existing subscriptions keep their `next_charge`, `charges` and status.
- Every payment after acceptance goes to the new merchant, because `charge`
  and `subscribe` read `plan.merchant` when they run. Earlier payments stay
  with the old merchant.
- Only the new merchant can manage the plan afterwards, including nominating
  someone else or handing it back.
- `nominate_merchant` and `accept_merchant` return `PlanInactive` for a
  deactivated plan and `ContractPaused` while paused.
  `cancel_merchant_nomination` works in both cases.
- `nominate_merchant` returns `NomineeIsMerchant` (code `24`) when the merchant
  nominates themselves; `accept_merchant` and `cancel_merchant_nomination`
  return `NoPendingMerchant` (code `23`) when nothing is pending.

## Scheduling rules

- A plan's `period` must be between `MIN_PERIOD_SECS` (3,600 seconds, one hour) and `MAX_PERIOD_SECS` (315,360,000 seconds, ten 365-day years), inclusive. `create_plan` returns `InvalidPeriod` outside that range. Ten years is longer than any real billing cycle and keeps schedule arithmetic far from the `u64` limit. The bound is checked only when a plan is created; it does not change plans that already exist.
- Without a trial (`trial_period == 0`, the default): the first period is paid on `subscribe`, so `charges = 1` and `next_charge = subscribe_time + period` at enrolment.
- With a trial (`trial_period > 0`): nothing is paid on `subscribe`, so `charges = 0` and `next_charge = subscribe_time + trial_period`. The first payment is due at exactly that timestamp (`charge` one second earlier returns `NotDue`), and after it the subscription follows the normal `period` schedule.
- Cancelling during the trial means nothing is ever charged.
- The merchant sets the trial with `set_trial_period(plan_id, trial_period)` (`0` removes it). It applies to new subscriptions only; existing subscriptions keep the schedule they were created with.
- On a successful charge: `next_charge += period`. If that is still in the past, the schedule resets to `now + period`. Missed periods are never back-billed.
- `charge` before `next_charge` returns `NotDue`.
- The schedule only moves forward: after a successful charge `next_charge` is strictly later than both the old value and `now`, and at most one period after `now`. Property tests in `test.rs` (`schedule` module) check this across the whole `u64` range.
- Schedule arithmetic is checked, never saturating. If the next date would be past `u64::MAX` (at `subscribe`, including the end of a trial, or at `charge` when neither `next_charge + period` nor `now + period` fits), the call returns `ScheduleOverflow` before any token transfer, so no funds move and the subscription is unchanged. Before this, `next_charge` saturated at `u64::MAX` and could be charged repeatedly at that timestamp.

## Storage layout

| Key                | Storage    | Value          | Notes                                              |
| ------------------ | ---------- | -------------- | -------------------------------------------------- |
| `PlanCount`        | instance   | `u64`          | Last issued plan id                                |
| `SubCount`         | instance   | `u64`          | Last issued subscription id                        |
| `Admin`            | instance   | `Address`      | Set once, atomically, by the constructor at deployment |
| `PendingAdmin`     | instance   | `Address`      | Nominated admin awaiting `accept_admin`            |
| `PlanMetadataHash(plan_id)` | persistent | `BytesN<32>` | Optional merchant-set hash of a plan's off-chain terms; `None` (key absent) until set; TTL extended on read/write |
| `Paused`           | instance   | `bool`         | Emergency pause flag (`false` when unset)          |
| `AllowedToken(token)` | persistent | `bool`      | Present (`true`) only for allow-listed tokens; removed by `disallow_token`; TTL extended on read/write |
| `Plan(plan_id)`    | persistent | `Plan`         | TTL extended on read/write                         |
| `Sub(sub_id)`      | persistent | `Subscription` | TTL extended on read/write                         |
| `SubscriptionsOf(subscriber)` | persistent | `Vec<u64>`    | Ordered list of `sub_id`s for `subscriber`; TTL extended on read/write |
| `ActiveSubscription(subscriber, plan_id)` | persistent | `u64` | Current active subscription id; removed on cancellation |
| `PlansOf(merchant)`          | persistent | `Vec<u64>`     | Ordered list of `plan_id`s created by or transferred to `merchant`; TTL extended on read/write |
| `PendingMerchant(plan_id)` | persistent | `Address` | Nominee for a two-step plan transfer; removed on acceptance or withdrawal; TTL extended on read/write |

TTLs: threshold 15 days, extend to 30 days (in ledgers, assuming ~5s ledgers).

Keepers and users can also call the permissionless `bump_subscription(sub_id)` entrypoint to extend the TTL of both `Sub(sub_id)` and its linked `Plan(plan_id)` (plus instance storage) without modifying any stored values.

`SubscriptionsOf(subscriber)` grows linearly with the number of subscriptions created by that subscriber (both active and cancelled entries remain in creation order). `list_subscriptions(subscriber, start, limit)` reads this key, extends its TTL when present, and returns a 0-based page of up to `limit` subscription ids (or an empty list if `limit == 0` or `start` is out of range).

`PlansOf(merchant)` is appended to by `create_plan` and by `accept_merchant`, and grows linearly with the number of plans that merchant has created or received (deactivated plans stay in the list). It is ordered by when each plan was created or received. `accept_merchant` removes a transferred plan from the previous merchant's list, keeping the order of the rest, and deletes the key when the list becomes empty. `list_plans(merchant, start, limit)` reads this key, extends its TTL to 30 days when it is below the 15-day threshold, and returns a 0-based page of up to `limit` plan ids. It returns an empty list when the merchant has no plans, `limit == 0`, or `start` is out of range; `start + limit` saturates instead of overflowing. Every `create_plan` write also extends the index TTL, so an active merchant's index does not expire.

## Authorization model

| Function          | Auth                      | Notes                                                          |
| ----------------- | ------------------------- | -------------------------------------------------------------- |
| *(constructor)*   | initial admin             | Sets `Admin` atomically at deployment; there is no entry point to call this again or otherwise reset the admin |
| `nominate_admin`  | current admin             | Starts two-step admin transfer (`PendingAdmin`)                |
| `accept_admin`    | pending admin             | Completes two-step transfer and clears `PendingAdmin`          |
| `pause`           | current admin             | Blocks `create_plan`, `subscribe`, `charge`, `nominate_merchant` and `accept_merchant` |
| `unpause`         | current admin             | Re-enables the calls blocked by `pause`                        |
| `allow_token`     | current admin             | Adds a token to the allow-list; `TokenAlreadyAllowed` if listed |
| `disallow_token`  | current admin             | Removes a token; `TokenNotAllowed` if not listed               |
| `create_plan`     | merchant                  | Reverts with `ContractPaused` while paused and `TokenNotAllowed` for unlisted tokens |
| `set_max_subscribers` | plan's merchant      | Requires the plan to be active; remains allowed while paused |
| `deactivate_plan` | plan's merchant           | Remains allowed while paused                                   |
| `set_trial_period` | plan's merchant          | Requires the plan to be active; remains allowed while paused |
| `set_plan_metadata_hash` | plan's merchant     | Sets or replaces a plan's off-chain terms hash; does not require the plan to be active and remains allowed while paused (it only changes how the plan is described, not what it charges) |
| `nominate_merchant` | plan's merchant         | Starts a two-step plan transfer; requires an active plan; reverts with `ContractPaused` while paused |
| `cancel_merchant_nomination` | plan's merchant | Withdraws a pending plan transfer; remains allowed while paused |
| `accept_merchant` | pending nominee           | Completes the transfer; requires an active plan; reverts with `ContractPaused` while paused |
| `subscribe`       | subscriber                | Reverts with `ContractPaused` while paused                     |
| `subscribe_with_approval` | subscriber         | Approves a bounded future allowance and subscribes under one auth tree |
| `cancel`          | subscription's subscriber | Always allowed, including while paused                         |
| `cancel_many`     | `subscriber` argument     | All-or-nothing cancel of up to 25 of that subscriber's subscriptions; allowed while paused |
| `charge`            | none (permissionless)     | Reverts with `ContractPaused` while paused                                                       |
| `charge_many`       | none (permissionless)     | Attempts at most 25 ids and returns a result for every in-bound item                              |
| `bump_subscription` | none (permissionless)     | Extends TTL on subscription and plan without modifying state; remains allowed while paused       |
| `get_plan` | none (read-only) | Returns `PlanNotFound` for an unknown id |
| `get_subscription` | none (read-only) | Returns `SubscriptionNotFound` for an unknown id |
| `get_subscription_status` | none (read-only) | Returns `Active`, `Due`, `Cancelled` or `Paused`; does not change stored state; errors if the subscription or its plan is unavailable |
| `plan_count` | none (read-only) | Returns the last issued plan id / number of plans created |
| `subscription_count` | none (read-only) | Returns the last issued subscription id / number of subscriptions created |
| `active_subscriber_count` | none (read-only) | Returns the number of `Active` subscriptions on a plan; never counts cancelled ones; `0` for unknown plans |
| `list_subscriptions` | none (read-only) | Pages a subscriber's subscription ids; returns an empty vector for an invalid page |
| `list_plans` | none (read-only) | Pages a merchant's plan ids (created or received); returns an empty vector for an invalid page |
| `is_due` | none (read-only) | Never authorizes a payment; returns `false` for paused, missing, cancelled, inactive, or not-yet-due subscriptions |
| `get_admin` | none (read-only) | Returns the current admin or `None` |
| `get_pending_admin` | none (read-only) | Returns the nominated admin or `None` |
| `get_pending_merchant` | none (read-only) | Returns a plan's nominated merchant, or `None` when no transfer is pending or the plan is unknown |
| `is_paused` | none (read-only) | Returns the pause state |
| `is_token_allowed` | none (read-only) | Returns whether a token is allow-listed |
| `get_plan_metadata_hash` | none (read-only) | Returns a plan's off-chain terms hash, or `None` if the merchant has not set one |
| `version` | none (read-only) | Returns the contract version |

`charge` is safe to leave open because the destination, amount and timing are fixed by the plan and the schedule, not by the caller. Admin control is intentionally narrow: an admin can only transfer the role in two steps (`nominate_admin` then `accept_admin`) or toggle the pause switch, and cannot custody funds, alter plans, or block `cancel`.

## Error codes

The contract returns the following error codes. The canonical definitions live in [`contracts/subscription-manager/src/errors.rs`](../contracts/subscription-manager/src/errors.rs). Every code is reachable through the public API: `error_coverage::every_error_variant_is_reachable_through_the_public_api` in `test.rs` triggers each one, and `the_variant_list_matches_errors_rs_and_the_architecture_doc` fails if this table and `errors.rs` disagree.

| Code | Name                      | When it is returned                                            |
| ---- | ------------------------- | -------------------------------------------------------------- |
| 1    | `InvalidAmount`           | Plan amount is zero or negative                                |
| 2    | `InvalidPeriod`           | Plan period is shorter than `MIN_PERIOD_SECS` or longer than `MAX_PERIOD_SECS` |
| 3    | `PlanNotFound`            | No plan exists for the given id                                |
| 4    | `PlanInactive`            | Plan was deactivated by its merchant: returned by `subscribe`, `subscribe_with_approval`, `charge`, `set_max_subscribers`, `set_trial_period`, `nominate_merchant` and `accept_merchant` |
| 5    | `SubscriptionNotFound`    | No subscription exists for the given id                        |
| 6    | `SubscriptionNotActive`   | Subscription has already been cancelled                        |
| 7    | `NotDue`                  | Next charge timestamp has not been reached                     |
| 8    | `PaymentFailed`           | Token `transfer_from` failed (balance or allowance)            |
| 9    | `PlanAlreadyInactive`     | Plan is already deactivated                                    |
| 10   | *(retired)*               | Was `AdminAlreadyInitialized`, returned by the removed `init_admin`. Not reused, so old clients see a clean miss rather than a reassigned meaning. |
| 11   | `AdminNotInitialized`     | Defensive check in admin-gated functions; unreachable through this contract's own API since the constructor always sets the admin at deployment |
| 12   | `NoPendingAdmin`          | `accept_admin` called with no nominated pending admin          |
| 13   | `ContractPaused`          | `create_plan`, `subscribe`, `subscribe_with_approval`, `charge`, `nominate_merchant` or `accept_merchant` called while paused |
| 14   | `AlreadyPaused`           | `pause` called while contract is already paused                |
| 15   | `NotPaused`               | `unpause` called while contract is not paused                  |
| 16   | `PlanFull`                | `subscribe` when the plan already has `max_subscribers` active subscriptions |
| 17   | `TokenNotAllowed`         | `create_plan` or `disallow_token` with a token not on the allow-list |
| 18   | `TokenAlreadyAllowed`     | `allow_token` with a token already on the allow-list           |
| 19   | `ScheduleOverflow`        | The next charge date would be past `u64::MAX`; nothing is charged |
| 20   | `DuplicateActiveSubscription` | Subscriber already has an active subscription to the plan     |
| 21   | `BatchTooLarge`           | `charge_many` or `cancel_many` was given more than 25 subscription ids |
| 22   | `SubscriberMismatch`      | A `cancel_many` list contains a subscription that belongs to another subscriber |
| 23   | `NoPendingMerchant`       | `accept_merchant` or `cancel_merchant_nomination` on a plan with no pending transfer |
| 24   | `NomineeIsMerchant`       | `nominate_merchant` named the plan's current merchant          |
| 25   | `IdExhausted`             | Plan or subscription ID counter cannot be incremented          |
| 26   | `SelfSubscription`        | Merchant attempted to subscribe to their own plan              |

## Contract panic-path review

Review scope: every Rust source file in `contracts/subscription-manager/src`.
No production `unwrap`, `expect`, `panic!`, or direct-indexing paths remain.
The test module has one deliberate panic that models an external hostile token
aborting its `transfer_from`; the contract catches the failed token invocation
as `PaymentFailed`, so this test-only panic is required to exercise rollback.

| Location | Construct | Decision |
| -------- | --------- | -------- |
| `test.rs`, hostile-token `transfer_from` | `panic!` | Retained: deliberate external-contract abort simulation in a test. |
| `test.rs`, authorization assertions | Direct `auths[0]` indexing | Replaced with optional `first()` checks, which fail as assertions rather than indexing panics. |
| `test.rs`, cancel-many fixtures | `get_unchecked` | Replaced with safe `get` defaults; fixtures construct the expected number of ids. |
| `storage.rs`, missing-value reads | `unwrap_or` / `unwrap_or_else` | Retained: these are non-panicking defaults for absent counters, flags, and indexes, not `unwrap()` calls. |
| `storage.rs`, ID allocation | unchecked `+ 1` | Replaced with `checked_add` and typed `IdExhausted` error (code 25); regression tests cover plan and subscription counters. |

## Security considerations

| Risk | Mitigation / status |
| ---- | ------------------- |
| Merchant over-charging | Amount fixed in plan; one charge per period; bounded by subscriber allowance. |
| Payee change through plan transfer | Two signatures (current merchant and nominee); terms unchanged; public `MerchantNominated` / `PlanTransferred` events; blocked while paused; subscribers can always cancel. See [ADR 0009](adr/0009-two-step-plan-transfer.md). |
| Stale approvals after cancel | `cancel` stops charges in this contract, but allowances persist on the token. Clients should revoke with `approve(..., 0, ...)`. Tracked in the backlog. |
| Malicious token contract | Plans can only use tokens the admin has put on the allow-list (see [Token allow-list](#token-allow-list)). Frontends should still show which token a plan uses. |
| Re-entrancy through the token | `charge` calls `transfer_from` before it updates the subscription, but Soroban rejects any call back into a contract that is already on the call stack. See [Re-entrancy](#re-entrancy). |
| Keeper griefing | Failed charges revert cleanly. No funds or state at risk. |
| Time manipulation | Uses ledger timestamp, which validators cannot skew meaningfully relative to a 1-hour minimum period. |
| Storage expiry | Entries extend TTL on use, and `bump_subscription(sub_id)` extends both a subscription and its plan without modifying values. An entry not touched for >30 days may archive and must be restored at the ledger level. |
| Upgrades / admin | None in v0.1 by design. |

### Token allow-list

- **Default state: empty.** A fresh deployment accepts no token, so no plan can be created until the admin (set by the constructor at deployment) has called `allow_token(token)` for each token merchants may use.
- **How a token becomes eligible:** the admin calls `allow_token(token)`, which stores `AllowedToken(token)` and emits `TokenAllowed`. `is_token_allowed(token)` reports the current state.
- **Removing a token — verified behavior (`#114`):** `disallow_token(token)` deletes the entry and emits `TokenDisallowed`. Only `create_plan` checks the list:
  - `create_plan` with the disallowed token fails with `TokenNotAllowed`.
  - `subscribe` and `subscribe_with_approval` on a plan that already uses the disallowed token still succeed, including for subscribers who join *after* the token was disallowed — `subscription_plan` (the shared check `subscribe` runs before creating a subscription) does not look at the allow-list at all, only at the plan's `active` flag, duplicate-subscription check and `max_subscribers` cap.
  - `charge` on an existing subscription in the disallowed token still succeeds; the allow-list is not consulted.
  - `cancel` is unaffected, as it always is regardless of token state.
  - Calling `allow_token(token)` again immediately makes it usable for new plans.
  - Merchants who want to stop a plan from accepting new subscribers after disallowing its token should also `deactivate_plan` it; `disallow_token` alone does not do that.
- The list only says which token contracts plans may name; it does not change how tokens are called.

### Plan metadata hash

A plan's `token`, `amount` and `period` describe what is charged, but not what the subscriber is agreeing to. `set_plan_metadata_hash(plan_id, hash)` lets a merchant anchor a 32-byte hash (for example, a SHA-256 digest of an off-chain terms document) for one of their plans, so a subscriber can later recompute the hash of the terms they were shown and check it against what the merchant committed to on-chain. `get_plan_metadata_hash(plan_id)` returns it, or `None` if never set. It is stored under its own `PlanMetadataHash(plan_id)` key, separate from `Plan`, so adding it did not change `Plan`'s storage shape. Setting it emits `PlanMetadataHashSet` (see [`docs/EVENT_SCHEMA.md`](EVENT_SCHEMA.md)). It does not require the plan to be active and is allowed while the contract is paused — it only changes how a plan is described, not what it charges, the same reasoning `set_trial_period` and `set_max_subscribers` already use. It has no effect on `create_plan`, `subscribe` or `charge`.

### Re-entrancy

`subscribe` and `charge` call the plan's token, which can be any contract. `charge` makes that call (`transfer_from`) before it advances `next_charge`, the order that would allow double charging on platforms with re-entrant calls.

Soroban does not allow a contract to be re-entered: while `SubscriptionManager` is on the call stack, any call back into it fails in the host. The tests in `contracts/subscription-manager/src/test.rs` (`reentrant_charge_from_token_is_rejected_and_charges_once` and `token_that_aborts_on_failed_reentry_leaves_state_untouched`) use a hostile token whose `transfer_from` calls `charge` again for the same subscription:

- If the token ignores the failed re-entry and completes the transfer, the outer `charge` succeeds once: `charges` goes up by one, `next_charge` moves one period, and exactly one payment reaches the merchant.
- If the token aborts because the re-entry failed, `charge` returns `PaymentFailed` and nothing changes: the subscription, its schedule and both balances stay as they were, and the token's own writes are rolled back.

Either way a token cannot use re-entry to charge a subscription twice in one period. Tokens can still misbehave in other ways (lie about balances, refuse transfers), which is why plans are limited to the [token allow-list](#token-allow-list).

## Design decisions

- **One contract, shared by all merchants**, rather than a factory of per-merchant contracts: simpler, cheaper, easier to audit. A factory model can be explored later.
- **First payment on subscribe** so merchants get paid immediately and the subscriber's balance is verified up front. Plans with a free trial are the exception: the balance is first checked when the trial ends, so subscribers must keep the allowance and funds in place until then.
- **Skip missed periods** to avoid surprise multi-month charges after downtime.
- **Pull model via allowance** instead of escrow: no locked funds, no custody risk.
