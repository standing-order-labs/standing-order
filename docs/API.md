# Contract API reference (`subscription-manager`)

Every public function of the `subscription-manager` contract, as implemented in
[`contracts/subscription-manager/src/lib.rs`](../contracts/subscription-manager/src/lib.rs). Errors are
cross-checked against [`errors.rs`](../contracts/subscription-manager/src/errors.rs) and events against
[`events.rs`](../contracts/subscription-manager/src/events.rs). This page only documents what is merged to
`main`; see [`ROADMAP.md`](ROADMAP.md) for planned work.

For a narrative walkthrough instead of a reference, see [`INTEGRATION.md`](INTEGRATION.md). For the typed
event shapes indexers decode, see [`EVENT_SCHEMA.md`](EVENT_SCHEMA.md).

## Pause behavior at a glance

`pause`/`unpause` (admin-only) gate six functions: `create_plan`, `subscribe`, `subscribe_with_approval`,
`charge` (and therefore `charge_many`), `nominate_merchant` and `accept_merchant`. Every other mutating
function, including `cancel` and `cancel_many`, works the same whether or not the contract is paused. Each
section below states this explicitly rather than leaving it implied.

---

## Admin

### `__constructor(admin: Address)`

- **Caller / authorization:** runs once, automatically, as part of the deployment transaction. It cannot be
  called afterwards.
- **Parameters:** `admin` — the address to become the contract's admin.
- **Errors:** none.
- **Events:** none.
- **Pause:** not applicable.

### `nominate_admin(new_admin: Address) -> Result<(), Error>`

- **Caller / authorization:** the current admin.
- **Parameters:** `new_admin` — the address nominated to take over.
- **Returns:** `()` on success.
- **Errors:** `AdminNotInitialized` if no admin is set yet.
- **Events:** none.
- **Pause:** not gated.

### `accept_admin() -> Result<(), Error>`

- **Caller / authorization:** the pending admin (the address last passed to `nominate_admin`).
- **Parameters:** none.
- **Returns:** `()` on success.
- **Errors:** `NoPendingAdmin` if no nomination is pending.
- **Events:** none.
- **Pause:** not gated.

### `pause() -> Result<(), Error>`

- **Caller / authorization:** the current admin.
- **Parameters:** none.
- **Returns:** `()` on success.
- **Errors:** `AdminNotInitialized`, `AlreadyPaused`.
- **Events:** none.
- **Pause:** this is the function that sets the paused flag; not itself gated by it (other than the
  already-paused check).

### `unpause() -> Result<(), Error>`

- **Caller / authorization:** the current admin.
- **Parameters:** none.
- **Returns:** `()` on success.
- **Errors:** `AdminNotInitialized`, `NotPaused`.
- **Events:** none.
- **Pause:** clears the paused flag; not itself gated by it (other than the not-paused check).

### `allow_token(token: Address) -> Result<(), Error>`

- **Caller / authorization:** the current admin.
- **Parameters:** `token` — a SEP-41 token contract address.
- **Returns:** `()` on success.
- **Errors:** `AdminNotInitialized`, `TokenAlreadyAllowed`.
- **Events:** `TokenAllowed { token }` (topic: `token`).
- **Pause:** not gated. A paused contract's admin can still change the allow-list.

### `disallow_token(token: Address) -> Result<(), Error>`

- **Caller / authorization:** the current admin.
- **Parameters:** `token`.
- **Returns:** `()` on success.
- **Errors:** `AdminNotInitialized`, `TokenNotAllowed`.
- **Events:** `TokenDisallowed { token }` (topic: `token`).
- **Pause:** not gated. Existing plans and subscriptions that already use the token are unaffected by
  disallowing it (see [`THREAT_MODEL.md`](THREAT_MODEL.md) for the verified, tested behavior of each
  function once a plan's token has been disallowed).

---

## Merchants

### `create_plan(merchant: Address, token: Address, amount: i128, period: u64) -> Result<u64, Error>`

- **Caller / authorization:** `merchant`.
- **Parameters:** `merchant`; `token` — must be on the allow-list; `amount` — strictly positive; `period` —
  seconds, must be within `[MIN_PERIOD_SECS, MAX_PERIOD_SECS]` (1 hour to 10 years).
- **Returns:** the new `plan_id` (`u64`).
- **Errors:** `ContractPaused`, `InvalidAmount`, `InvalidPeriod`, `TokenNotAllowed`, `IdExhausted` (the plan
  id counter is at its maximum).
- **Events:** `PlanCreated { plan_id, merchant, token, amount, period }` (topic: `plan_id`).
- **Pause:** blocked while paused.

### `set_max_subscribers(plan_id: u64, max_subscribers: Option<u32>) -> Result<(), Error>`

- **Caller / authorization:** the plan's merchant.
- **Parameters:** `plan_id`; `max_subscribers` — `None` removes the cap. Lowering the cap below the current
  active-subscriber count never cancels anyone; it only blocks new subscriptions.
- **Returns:** `()` on success.
- **Errors:** `PlanNotFound`, `PlanInactive`.
- **Events:** `MaxSubscribersSet { plan_id, max_subscribers }` (topic: `plan_id`).
- **Pause:** not gated.

### `deactivate_plan(plan_id: u64) -> Result<(), Error>`

- **Caller / authorization:** the plan's merchant.
- **Parameters:** `plan_id`.
- **Returns:** `()` on success.
- **Errors:** `PlanNotFound`, `PlanAlreadyInactive`.
- **Events:** `PlanDeactivated { plan_id }` (topic: `plan_id`).
- **Pause:** not gated. No new subscriptions are accepted and no further charges succeed on a deactivated
  plan, independent of the contract's pause state.

### `set_trial_period(plan_id: u64, trial_period: u64) -> Result<(), Error>`

- **Caller / authorization:** the plan's merchant.
- **Parameters:** `plan_id`; `trial_period` — seconds; `0` removes the trial. Existing subscriptions keep
  their current schedule.
- **Returns:** `()` on success.
- **Errors:** `PlanNotFound`, `PlanInactive`.
- **Events:** `TrialPeriodSet { plan_id, trial_period }` (topic: `plan_id`).
- **Pause:** not gated.

### `set_plan_metadata_hash(plan_id: u64, hash: BytesN<32>) -> Result<(), Error>`

- **Caller / authorization:** the plan's merchant.
- **Parameters:** `plan_id`; `hash` — a 32-byte hash of the plan's off-chain terms document. Calling it again
  replaces the previous hash. The hash is informational: it does not affect `subscribe` or `charge`.
- **Returns:** `()` on success.
- **Errors:** `PlanNotFound`.
- **Events:** `PlanMetadataHashSet { plan_id, hash }` (topic: `plan_id`).
- **Pause:** not gated. Also allowed on a deactivated plan.

### `nominate_merchant(plan_id: u64, new_merchant: Address) -> Result<(), Error>`

- **Caller / authorization:** the plan's current merchant.
- **Parameters:** `plan_id`; `new_merchant` — must differ from the current merchant.
- **Returns:** `()` on success.
- **Errors:** `ContractPaused`, `PlanNotFound`, `PlanInactive`, `NomineeIsMerchant`.
- **Events:** `MerchantNominated { plan_id, merchant, nominee }` (topic: `plan_id`).
- **Pause:** blocked while paused.

### `cancel_merchant_nomination(plan_id: u64) -> Result<(), Error>`

- **Caller / authorization:** the plan's current merchant.
- **Parameters:** `plan_id`.
- **Returns:** `()` on success.
- **Errors:** `PlanNotFound`, `NoPendingMerchant`.
- **Events:** `MerchantNominationCancelled { plan_id, nominee }` (topic: `plan_id`).
- **Pause:** not gated. Allowed while paused and on a deactivated plan, since it only removes a pending
  change and moves no funds.

### `accept_merchant(plan_id: u64) -> Result<(), Error>`

- **Caller / authorization:** the nominated address (set by `nominate_merchant`).
- **Parameters:** `plan_id`.
- **Returns:** `()` on success.
- **Errors:** `ContractPaused`, `PlanNotFound`, `NoPendingMerchant`, `PlanInactive`.
- **Events:** `PlanTransferred { plan_id, from, to }` (topic: `plan_id`).
- **Pause:** blocked while paused.

---

## Subscribers

### `subscribe(subscriber: Address, plan_id: u64) -> Result<u64, Error>`

- **Caller / authorization:** `subscriber`.
- **Parameters:** `subscriber`; `plan_id`. The subscriber must separately call the plan's token's
  `approve(subscriber, <this contract>, amount, live_until_ledger)` to allow future `charge` calls; this
  function does not grant an allowance itself.
- **Returns:** the new `sub_id` (`u64`).
- **Errors:** `ContractPaused`, `PlanNotFound`, `PlanInactive`, `SelfSubscription` (the subscriber is the
  plan's merchant), `DuplicateActiveSubscription`, `PlanFull`, `ScheduleOverflow`, `IdExhausted` (the
  subscription id counter is at its maximum). The plan's token `transfer` call (for the first period, when the plan has no trial)
  can also fail at the token level if the subscriber's balance is insufficient; that surfaces as the
  token contract's own error, not one of this contract's.
- **Events:** `Subscribed { sub_id, plan_id, subscriber }` (topics: `sub_id`, `plan_id`).
- **Pause:** blocked while paused.

### `subscribe_with_approval(subscriber: Address, plan_id: u64, allowance: i128, live_until_ledger: u32) -> Result<u64, Error>`

- **Caller / authorization:** `subscriber`. Combines the token `approve` call and `subscribe` into one
  authorization tree.
- **Parameters:** `subscriber`; `plan_id`; `allowance` — the bounded total this contract may later pull via
  `charge` (not unlimited); `live_until_ledger` — the token allowance's expiration ledger.
- **Returns:** the new `sub_id` (`u64`).
- **Errors:** same as `subscribe`.
- **Events:** `Subscribed { sub_id, plan_id, subscriber }` (topics: `sub_id`, `plan_id`).
- **Pause:** blocked while paused.

### `cancel(sub_id: u64) -> Result<(), Error>`

- **Caller / authorization:** the subscription's subscriber.
- **Parameters:** `sub_id`.
- **Returns:** `()` on success.
- **Errors:** `SubscriptionNotFound`, `SubscriptionNotActive`.
- **Events:** `Cancelled { sub_id }` (topic: `sub_id`).
- **Pause:** **not gated — works even while the contract is paused.** This is deliberate: a subscriber
  must always be able to stop future charges. Does not revoke the subscriber's token allowance; see
  [`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md).

### `cancel_many(subscriber: Address, sub_ids: Vec<u64>) -> Result<(), Error>`

- **Caller / authorization:** `subscriber`, once, covering every id in the list.
- **Parameters:** `subscriber`; `sub_ids` — up to `MAX_CANCEL_MANY` (25) ids.
- **Returns:** `()` on success.
- **Errors:** `BatchTooLarge` (list too long), `SubscriptionNotFound` (unknown id), `SubscriberMismatch` (an
  id belongs to a different subscriber), `SubscriptionNotActive` (an id is already cancelled, or repeated
  in the list). All-or-nothing: every id is checked before anything is written, so any one failure leaves
  every listed subscription untouched. An empty list succeeds and changes nothing.
- **Events:** one `Cancelled { sub_id }` per cancelled subscription, in list order.
- **Pause:** **not gated**, matching `cancel`.

---

## Keepers (permissionless)

### `charge(sub_id: u64) -> Result<(), Error>`

- **Caller / authorization:** anyone; no `require_auth` at all. Funds move only because the subscriber
  already granted a token allowance when subscribing.
- **Parameters:** `sub_id`.
- **Returns:** `()` on success.
- **Errors:** `ContractPaused`, `SubscriptionNotFound`, `SubscriptionNotActive`, `PlanNotFound`,
  `PlanInactive`, `NotDue` (the next charge timestamp has not been reached), `ScheduleOverflow` (the next
  schedule date would overflow `u64`; no funds move), `PaymentFailed` (the token `transfer_from` failed,
  usually insufficient balance or allowance).
- **Events:** `Charged { sub_id, amount, charges, next_charge }` (topic: `sub_id`).
- **Pause:** blocked while paused.

### `charge_many(sub_ids: Vec<u64>) -> Result<Vec<ChargeManyResult>, Error>`

- **Caller / authorization:** anyone; delegates to `charge` for each id.
- **Parameters:** `sub_ids` — up to `MAX_CHARGE_MANY` (25) ids.
- **Returns:** a `ChargeManyResult { sub_id, error: Option<u32> }` per input id, in order. `error` is the
  contract error code if that id's `charge` failed (including `NotDue`), or `None` on success. A failed or
  not-due item never stops the rest of the batch from being attempted.
- **Errors:** `BatchTooLarge` if the list itself exceeds the limit (rejected before any item runs; no
  per-item error in this case).
- **Events:** one `Charged` per successfully-charged id, same as calling `charge` individually.
- **Pause:** each per-item `charge` is itself blocked while paused (surfacing as that item's `error`); the
  batch call as a whole does not separately check pause state.

### `bump_subscription(sub_id: u64) -> Result<(), Error>`

- **Caller / authorization:** anyone; no `require_auth`.
- **Parameters:** `sub_id`.
- **Returns:** `()` on success. Extends the TTL of the subscription entry and its referenced plan entry
  without modifying either's stored value.
- **Errors:** `SubscriptionNotFound`, `PlanNotFound`.
- **Events:** none.
- **Pause:** not gated.

---

## Views (read-only, no authorization)

None of the views below require authorization. Only `is_due` and `get_subscription_status` check the pause
flag, as noted individually.

| Function | Parameters | Returns | Pause |
| --- | --- | --- | --- |
| `get_plan(plan_id: u64)` | `plan_id` | `Result<Plan, Error>` — `Err(PlanNotFound)` if unknown | not gated |
| `get_subscription(sub_id: u64)` | `sub_id` | `Result<Subscription, Error>` — `Err(SubscriptionNotFound)` if unknown | not gated |
| `get_subscription_status(sub_id: u64)` | `sub_id` | `Result<SubscriptionStatus, Error>`: `Cancelled`, `Paused` (contract paused or plan inactive), `Due` or `Active`. `Err(SubscriptionNotFound)` if unknown, `Err(PlanNotFound)` if its plan is unavailable | **returns `Paused` while the contract is paused**, unless the subscription is cancelled |
| `get_plan_metadata_hash(plan_id: u64)` | `plan_id` | `Option<BytesN<32>>`; `None` if the merchant has not set one or the plan does not exist | not gated |
| `plan_count()` | — | `u64`, the number of plans ever created | not gated |
| `subscription_count()` | — | `u64`, the number of subscriptions ever created | not gated |
| `active_subscriber_count(plan_id: u64)` | `plan_id` | `u32`; `0` for an unknown plan id | not gated |
| `list_subscriptions(subscriber: Address, start: u32, limit: u32)` | `subscriber`, 0-based `start`, `limit` | `Vec<u64>` of that subscriber's subscription ids (active and cancelled), creation order; empty if `limit == 0` or `start` is out of range | not gated |
| `list_plans(merchant: Address, start: u32, limit: u32)` | `merchant`, 0-based `start`, `limit` | `Vec<u64>` of that merchant's plan ids (active and deactivated), in the order they were created or received; empty if `limit == 0` or `start` is out of range | not gated |
| `is_due(sub_id: u64)` | `sub_id` | `bool` — `true` if `charge(sub_id)` would currently pass its time and status checks (does not check balance/allowance) | **returns `false` whenever the contract is paused**, even for a subscription that would otherwise be due |
| `get_admin()` | — | `Option<Address>` | not gated |
| `get_pending_admin()` | — | `Option<Address>` | not gated |
| `get_pending_merchant(plan_id: u64)` | `plan_id` | `Option<Address>`; `None` if no transfer is pending or the plan does not exist | not gated |
| `is_paused()` | — | `bool` | not gated (by definition) |
| `is_token_allowed(token: Address)` | `token` | `bool` | not gated |
| `version()` | — | `u32`, bumped on every release | not gated |

None of the views emit events.
