# Authorization matrix

This table covers all 38 public functions in
[`SubscriptionManager`](../contracts/subscription-manager/src/lib.rs), including
its deployment constructor. It follows executable checks, including the private
subscription helpers and [storage helpers](../contracts/subscription-manager/src/storage.rs).
See [API](API.md) for parameters and [event schema](EVENT_SCHEMA.md) for payloads.

## Reading the table

- **Authorization** identifies the address passed to `require_auth()`, not the
  transaction submitter. An address may be an account or a contract implementing
  Soroban authorization. Permissionless means no caller authorization is required
  by this contract; it does not waive transaction fees, token rules, or state checks.
- **While paused** describes the contract-wide pause, not plan deactivation.
  “Allowed” means there is no pause rejection; other checks still apply.
- **Errors** lists named [contract errors](../contracts/subscription-manager/src/errors.rs),
  including helper errors. Failed authorization, host failures, and direct token
  invocation failures can abort outside this enum. “None” is not a guarantee that
  every host invocation succeeds. Error lists are not a promise of check order.
- **Events** lists successful subscription-manager events, using their Rust type
  names. Token contracts may emit their own events. No manager event is emitted
  for constructor/admin transfer/pause operations in the current implementation.

## Public functions

| Function | Authorization | While paused | Contract errors / result qualifications | Manager events |
| --- | --- | --- | --- | --- |
| `__constructor` | Supplied `admin` | Deployment only; no pause check | None; initializes admin atomically | None |
| `nominate_admin` | Stored current admin | Allowed | `AdminNotInitialized` | None |
| `accept_admin` | Stored pending admin | Allowed | `NoPendingAdmin` | None |
| `pause` | Stored current admin | Rejects an already-paused contract | `AdminNotInitialized`, `AlreadyPaused` | None |
| `unpause` | Stored current admin | Allowed; resumes operation | `AdminNotInitialized`, `NotPaused` if already running | None |
| `allow_token` | Stored current admin | Allowed | `AdminNotInitialized`, `TokenAlreadyAllowed` | `TokenAllowed` |
| `disallow_token` | Stored current admin | Allowed | `AdminNotInitialized`, `TokenNotAllowed` | `TokenDisallowed` |
| `create_plan` | Supplied `merchant` | `ContractPaused` | `ContractPaused`, `InvalidAmount`, `InvalidPeriod`, `TokenNotAllowed`, `IdExhausted` | `PlanCreated` |
| `set_max_subscribers` | Stored plan merchant | Allowed | `PlanNotFound`, `PlanInactive` | `MaxSubscribersSet` |
| `deactivate_plan` | Stored plan merchant | Allowed | `PlanNotFound`, `PlanAlreadyInactive` | `PlanDeactivated` |
| `set_trial_period` | Stored plan merchant | Allowed | `PlanNotFound`, `PlanInactive` | `TrialPeriodSet` |
| `set_plan_metadata_hash` | Stored plan merchant | Allowed, including deactivated plans | `PlanNotFound` | `PlanMetadataHashSet` |
| `get_plan_metadata_hash` | Permissionless | Allowed | None; `None` when no hash is stored | None |
| `nominate_merchant` | Stored current plan merchant | `ContractPaused` | `ContractPaused`, `PlanNotFound`, `PlanInactive`, `NomineeIsMerchant` | `MerchantNominated` |
| `cancel_merchant_nomination` | Stored current plan merchant | Allowed, including deactivated plans | `PlanNotFound`, `NoPendingMerchant` | `MerchantNominationCancelled` |
| `accept_merchant` | Stored pending merchant for the plan | `ContractPaused` | `ContractPaused`, `PlanNotFound`, `NoPendingMerchant`, `PlanInactive` | `PlanTransferred` |
| `subscribe` | Supplied `subscriber`; token transfer must also be authorized when there is no trial | `ContractPaused` | `ContractPaused`, `PlanNotFound`, `PlanInactive`, `SelfSubscription`, `DuplicateActiveSubscription`, `PlanFull`, `ScheduleOverflow`, `IdExhausted`; direct token transfer may abort | `Subscribed` |
| `subscribe_with_approval` | Supplied `subscriber`, including nested token approval and any first-payment transfer | `ContractPaused` | Same named errors as `subscribe`; direct token approval/transfer may abort | `Subscribed` |
| `cancel` | Stored subscription subscriber | Allowed, including inactive plans | `SubscriptionNotFound`, `SubscriptionNotActive` | `Cancelled` |
| `cancel_many` | Supplied `subscriber`; each stored subscription must belong to them | Allowed | `BatchTooLarge`, `SubscriptionNotFound`, `SubscriberMismatch`, `SubscriptionNotActive` (also duplicate IDs); empty list succeeds after authorization | One `Cancelled` per ID, in input order |
| `charge` | Permissionless; contract uses existing subscriber token allowance | `ContractPaused` | `ContractPaused`, `SubscriptionNotFound`, `SubscriptionNotActive`, `PlanNotFound`, `PlanInactive`, `NotDue`, `ScheduleOverflow`, `PaymentFailed` | `Charged` |
| `charge_many` | Permissionless; each successful charge uses the existing token allowance | Each item reports `ContractPaused`; empty batch succeeds | Top-level `BatchTooLarge`; otherwise each item's `error` contains a `charge` error code or `None` | One `Charged` per successful item |
| `bump_subscription` | Permissionless | Allowed | `SubscriptionNotFound`, `PlanNotFound`; refreshes TTL via storage helpers | None |
| `get_plan` | Permissionless | Allowed | `PlanNotFound` | None |
| `get_subscription` | Permissionless | Allowed | `SubscriptionNotFound` | None |
| `get_subscription_status` | Permissionless | Returns `Cancelled` for cancelled subscriptions; otherwise `Paused` | `SubscriptionNotFound`; `PlanNotFound` only when not cancelled or globally paused | None |
| `plan_count` | Permissionless | Allowed | None | None |
| `subscription_count` | Permissionless | Allowed | None | None |
| `active_subscriber_count` | Permissionless | Allowed; pause does not change active count | None; unknown plan returns `0` | None |
| `list_subscriptions` | Permissionless; the supplied address is a filter | Allowed | None; empty result for unknown subscriber, zero limit, or out-of-range start | None |
| `list_plans` | Permissionless; the supplied address is a filter | Allowed | None; empty result for unknown merchant, zero limit, or out-of-range start | None |
| `is_due` | Permissionless | Returns `false` | None; also `false` for missing subscription/plan, cancelled subscription, inactive plan, or future due time | None |
| `get_admin` | Permissionless | Allowed | None; returns optional stored admin | None |
| `get_pending_admin` | Permissionless | Allowed | None; returns optional pending admin | None |
| `get_pending_merchant` | Permissionless | Allowed | None; returns optional pending merchant | None |
| `is_paused` | Permissionless | Returns `true` | None | None |
| `is_token_allowed` | Permissionless | Allowed | None; returns allow-list membership | None |
| `version` | Permissionless | Allowed | None; currently returns `2` | None |

## Important boundaries

- The pause gate runs before authorization in `create_plan`, `subscribe`,
  `subscribe_with_approval`, `nominate_merchant`, and `accept_merchant`.
  `charge_many` checks its batch limit before calling `charge` for each item;
  it does not return a top-level `ContractPaused` error for an ordinary batch.
- First payments use direct token `transfer`, and combined subscription uses
  direct `approve`. Their failures are not converted to `PaymentFailed`.
  `charge` uses `try_transfer_from` and maps a failed transfer to `PaymentFailed`.
  A keeper cannot choose the recipient or amount: both come from the stored plan.
- Cancelling does not revoke token allowance. Subscribers must revoke it at the
  token separately; see [allowance revocation](ALLOWANCE_REVOCATION.md).
- Read APIs do not require the queried merchant/subscriber to authorize. Some
  storage reads refresh TTL; permissionless access does not mean no storage work.
- Metadata updates work on deactivated plans, but `set_trial_period` and
  `set_max_subscribers` explicitly reject inactive plans. Admin acceptance and
  nomination remain available during a pause.

When changing `lib.rs`, review every affected row, helper-returned error, and
event. Keep this table synchronized with the public function list and the API.
