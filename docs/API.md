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
