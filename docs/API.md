# Contract API reference

Every public function of `subscription-manager`, as implemented in
[`lib.rs`](../contracts/subscription-manager/src/lib.rs). For each one: who has
to authorize it, its parameters and return value, the errors it can return, the
events it emits, and what happens while the contract is paused.

## Conventions

- **Authorization.** "Requires `x`" means the function calls
  `x.require_auth()`. A missing or wrong signature aborts the call with a host
  auth error, not one of the contract errors below.
- **Errors** are listed in the order the function checks them. The numbers
  match [`errors.rs`](../contracts/subscription-manager/src/errors.rs) and the
  [error codes table](ARCHITECTURE.md#error-codes).
- **Events** link to their entry in [EVENT_SCHEMA.md](EVENT_SCHEMA.md). A call
  that returns an error emits nothing and changes nothing.
- **Pause.** `pause` blocks `create_plan`, `subscribe`, `subscribe_with_approval`
  and `charge` with `ContractPaused` (13). Every other function works while the
  contract is paused, so admins can still manage it and subscribers can still
  cancel.
- **Types.** `Plan`, `Subscription`, `SubscriptionStatus` and
  `ChargeManyResult` are defined in
  [`types.rs`](../contracts/subscription-manager/src/types.rs).

## Admin

The admin role is set once with `init_admin` and moved with a two-step
transfer (`nominate_admin`, then `accept_admin`). None of the admin functions
emit an event except the two allow-list changes.

### `init_admin(admin: Address)`

Sets the contract admin. Can only succeed once.

- **Authorization:** requires `admin` (the new admin signs for itself).
- **Returns:** nothing.
- **Errors:** `AdminAlreadyInitialized` (10) if an admin is already set,
  including after an admin transfer. This is checked before authorization.
- **Events:** none.
- **While paused:** allowed (the contract cannot be paused before an admin exists).

### `nominate_admin(new_admin: Address)`

Starts an admin transfer by recording `new_admin` as the pending admin.
Nominating again replaces the previous nominee.

- **Authorization:** requires the current admin.
- **Returns:** nothing.
- **Errors:** `AdminNotInitialized` (11).
- **Events:** none.
- **While paused:** allowed.

### `accept_admin()`

Completes the transfer: the pending admin becomes the admin and the pending
slot is cleared. Only the latest nominee can accept.

- **Authorization:** requires the pending admin.
- **Returns:** nothing.
- **Errors:** `NoPendingAdmin` (12).
- **Events:** none.
- **While paused:** allowed.

### `pause()`

Blocks `create_plan`, `subscribe`, `subscribe_with_approval` and `charge`.

- **Authorization:** requires the admin.
- **Returns:** nothing.
- **Errors:** `AdminNotInitialized` (11), `AlreadyPaused` (14).
- **Events:** none.

### `unpause()`

Lifts the pause.

- **Authorization:** requires the admin.
- **Returns:** nothing.
- **Errors:** `AdminNotInitialized` (11), `NotPaused` (15).
- **Events:** none.
- **While paused:** this is the way out of it.

### `allow_token(token: Address)`

Adds a SEP-41 token to the allow-list, so merchants can create plans with it.

- **Authorization:** requires the admin.
- **Returns:** nothing.
- **Errors:** `AdminNotInitialized` (11), `TokenAlreadyAllowed` (18).
- **Events:** [`TokenAllowed`](EVENT_SCHEMA.md#tokenallowed).
- **While paused:** allowed.

### `disallow_token(token: Address)`

Removes a token from the allow-list. New plans can no longer use it. Existing
plans and subscriptions on that token keep working.

- **Authorization:** requires the admin.
- **Returns:** nothing.
- **Errors:** `AdminNotInitialized` (11), `TokenNotAllowed` (17) if the token
  is not on the list.
- **Events:** [`TokenDisallowed`](EVENT_SCHEMA.md#tokendisallowed).
- **While paused:** allowed.

## Merchants

A merchant is whoever creates a plan. Every plan function after `create_plan`
requires the authorization of the plan's `merchant`.

### `create_plan(merchant: Address, token: Address, amount: i128, period: u64) -> u64`

Publishes a plan: `amount` of `token` every `period` seconds. The plan starts
active, with no free trial and no subscriber cap.

- **Authorization:** requires `merchant`.
- **Returns:** the new `plan_id`. Ids start at 1 and increase by one.
- **Errors:** `ContractPaused` (13), `InvalidAmount` (1) if `amount <= 0`,
  `InvalidPeriod` (2) if `period` is shorter than `MIN_PERIOD_SECS` (3,600
  seconds), `TokenNotAllowed` (17) if `token` is not on the allow-list.
- **Events:** [`PlanCreated`](EVENT_SCHEMA.md#plancreated).
- **While paused:** blocked.

### `set_max_subscribers(plan_id: u64, max_subscribers: Option<u32>)`

Caps the number of active subscriptions the plan accepts. `None` removes the
cap. Lowering the cap below the current count cancels nobody: it only blocks
new subscriptions until enough subscribers leave.

- **Authorization:** requires the plan's merchant.
- **Returns:** nothing.
- **Errors:** `PlanNotFound` (3), `PlanInactive` (4).
- **Events:** [`MaxSubscribersSet`](EVENT_SCHEMA.md#maxsubscribersset).
- **While paused:** allowed.

### `deactivate_plan(plan_id: u64)`

Stops the plan for good. It accepts no new subscriptions, and existing
subscriptions can no longer be charged (`charge` returns `PlanInactive`). There
is no function to reactivate a plan.

- **Authorization:** requires the plan's merchant.
- **Returns:** nothing.
- **Errors:** `PlanNotFound` (3), `PlanAlreadyInactive` (9).
- **Events:** [`PlanDeactivated`](EVENT_SCHEMA.md#plandeactivated).
- **While paused:** allowed.

### `set_trial_period(plan_id: u64, trial_period: u64)`

Sets the free-trial length, in seconds, for new subscriptions. `0` removes the
trial. Existing subscriptions keep their schedule.

- **Authorization:** requires the plan's merchant.
- **Returns:** nothing.
- **Errors:** `PlanNotFound` (3), `PlanInactive` (4).
- **Events:** [`TrialPeriodSet`](EVENT_SCHEMA.md#trialperiodset).
- **While paused:** allowed.

## Subscribers and keepers

### `subscribe(subscriber: Address, plan_id: u64) -> u64`

Subscribes to a plan. Without a trial, the first period is paid at once,
straight from `subscriber` to the merchant, and the next charge is due one
`period` later. With a trial, nothing is paid and the first charge is due when
the trial ends. For later charges the subscriber must also approve this
contract on the token (or use `subscribe_with_approval`).

- **Authorization:** requires `subscriber`.
- **Returns:** the new `sub_id`. Ids start at 1 and increase by one.
- **Errors:** `ContractPaused` (13), `PlanNotFound` (3), `PlanInactive` (4),
  `DuplicateActiveSubscription` (20) if `subscriber` already has an active
  subscription to this plan, `PlanFull` (16) if the plan is at its
  `max_subscribers` cap, `ScheduleOverflow` (19). If the first payment fails
  (for example, the balance is too low), the token's error aborts the whole
  call and nothing is stored.
- **Events:** [`Subscribed`](EVENT_SCHEMA.md#subscribed), plus the token's own
  transfer event when the first period is paid.
- **While paused:** blocked.

### `subscribe_with_approval(subscriber: Address, plan_id: u64, allowance: i128, live_until_ledger: u32) -> u64`

Same as `subscribe`, but it also calls the token's `approve`, so the subscriber
grants the allowance for future charges and subscribes with one authorization.
`allowance` is the total this contract may later pull; it is not unlimited.
`live_until_ledger` is when the allowance expires. See the one-signature
example in the [README](../README.md#one-signature-subscription).

- **Authorization:** requires `subscriber`, covering both the subscription and
  the token approval.
- **Returns:** the new `sub_id`.
- **Errors:** the same as `subscribe`. They are all checked before the approval,
  so a rejected call never changes the allowance. A failing approval or first
  payment aborts the whole call.
- **Events:** [`Subscribed`](EVENT_SCHEMA.md#subscribed), plus the token's
  approve and transfer events.
- **While paused:** blocked.

### `cancel(sub_id: u64)`

Cancels an active subscription. It is never charged again, and its slot under
the plan's `max_subscribers` cap is freed. Cancelling does not revoke the token
allowance; see [ALLOWANCE_REVOCATION.md](ALLOWANCE_REVOCATION.md).

- **Authorization:** requires the subscription's `subscriber`.
- **Returns:** nothing.
- **Errors:** `SubscriptionNotFound` (5), `SubscriptionNotActive` (6) if it is
  already cancelled.
- **Events:** [`Cancelled`](EVENT_SCHEMA.md#cancelled).
- **While paused:** allowed, so subscribers can always leave.

### `charge(sub_id: u64)`

Pulls the next payment from the subscriber to the merchant once the
subscription is due. Missed periods are skipped, not back-billed: the next
charge stays on the original cadence if that is still in the future, otherwise
it is one period from now.

- **Authorization:** none. Anyone can call it (keepers, merchants, subscribers).
- **Returns:** nothing.
- **Errors:** `ContractPaused` (13), `SubscriptionNotFound` (5),
  `SubscriptionNotActive` (6), `PlanNotFound` (3), `PlanInactive` (4),
  `NotDue` (7), `ScheduleOverflow` (19), `PaymentFailed` (8) if the token
  transfer fails (usually not enough balance or allowance). A failed charge
  moves no funds and leaves the schedule unchanged.
- **Events:** [`Charged`](EVENT_SCHEMA.md#charged), plus the token's transfer event.
- **While paused:** blocked.

### `charge_many(sub_ids: Vec<u64>) -> Vec<ChargeManyResult>`

Runs `charge` on each id in order, up to `MAX_CHARGE_MANY` (25) ids. One
failure does not stop the rest.

- **Authorization:** none.
- **Returns:** one `ChargeManyResult { sub_id, error }` per input id, in input
  order. `error` is `None` on success, or the contract error code that `charge`
  returned for that id (for example `7` for `NotDue`).
- **Errors:** `BatchTooLarge` (21) if more than 25 ids are passed. This is
  checked before any id is charged. Per-item errors go in the results instead.
- **Events:** a [`Charged`](EVENT_SCHEMA.md#charged) event for each successful item.
- **While paused:** the call itself succeeds, but every item records
  `ContractPaused` (13) and nothing is charged.

### `bump_subscription(sub_id: u64)`

Extends the storage TTL of a subscription and its plan without changing them,
so entries that are rarely touched do not expire.

- **Authorization:** none.
- **Returns:** nothing.
- **Errors:** `SubscriptionNotFound` (5), `PlanNotFound` (3).
- **Events:** none.
- **While paused:** allowed.

## Views

Read-only functions. None of them require authorization, return a contract
error other than the two "not found" cases below, or emit events. All of them
work while the contract is paused.

| Function | Returns | Notes |
| --- | --- | --- |
| `get_plan(plan_id: u64)` | `Plan` | `PlanNotFound` (3) for an unknown id. |
| `get_subscription(sub_id: u64)` | `Subscription` | `SubscriptionNotFound` (5) for an unknown id. |
| `plan_count()` | `u64` | Plans created so far, including deactivated ones. |
| `subscription_count()` | `u64` | Subscriptions created so far, including cancelled ones. |
| `active_subscriber_count(plan_id: u64)` | `u32` | Active subscriptions on the plan, as counted for `max_subscribers`. `0` for an unknown plan. |
| `list_subscriptions(subscriber: Address, start: u32, limit: u32)` | `Vec<u64>` | The subscriber's subscription ids in creation order, cancelled ones included. `start` is a 0-based offset; at most `limit` ids. Empty when `limit` is 0 or `start` is past the end. `limit` is not capped. |
| `list_plans(merchant: Address, start: u32, limit: u32)` | `Vec<u64>` | The merchant's plan ids in creation order, deactivated ones included. Same paging rules as `list_subscriptions`. |
| `is_due(sub_id: u64)` | `bool` | `true` if `charge` would pass its pause, status, plan and time checks now. It does not check balance or allowance. Always `false` while paused, and `false` for unknown ids. |
| `get_admin()` | `Option<Address>` | `None` until `init_admin`. |
| `get_pending_admin()` | `Option<Address>` | The current nominee, if any. |
| `is_paused()` | `bool` | |
| `is_token_allowed(token: Address)` | `bool` | Whether plans can be created with `token`. |
| `version()` | `u32` | Contract version, bumped on every release. Currently `2`. |
