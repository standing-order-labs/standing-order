# ADR 0010: Reject merchant self-subscription

**Status:** Accepted

## Context

Nothing previously stated whether an account could subscribe to a plan where it is already the plan's `merchant`. On a SEP-41 token, a `transfer` or `transfer_from` with `from == to` does not change net token balances, yet allowing the subscription would still increment `active_subscriber_count`, consume a slot under `max_subscribers`, spend token allowance during `charge`, and emit `Subscribed` and `Charged` events that look like real customer activity.

Allowing self-subscription was considered as a convenience for manual testing, while rejecting it keeps on-chain subscriber counts and payment events meaningful and matches the precedent in [ADR 0009](0009-two-step-plan-transfer.md), which rejects a merchant nominating themselves (`NomineeIsMerchant`).

## Decision

Reject self-subscription in both `subscribe` and `subscribe_with_approval` with a new typed error `Error::SelfSubscription` (code `25`).

Rules:

1. **Checked before token calls or state writes.** `subscription_plan` checks `*subscriber == plan.merchant` after verifying the plan exists and is active, before checking duplicates, caps, schedules, token approvals, or token transfers.
2. **Applies to the current merchant.** After a plan ownership transfer (`accept_merchant`), the check applies to the new merchant; the previous merchant may subscribe like any other account.
3. **Existing subscriptions on transferred plans are left intact.** Consistent with [ADR 0009](0009-two-step-plan-transfer.md), `accept_merchant` does not alter or cancel an existing subscription if the nominee happened to subscribe before taking over the plan; that account can still `cancel` it, and cannot open a new subscription while it owns the plan.
4. **Cross-plan subscriptions remain allowed.** An account that is the merchant of plan A may still subscribe to plan B owned by another merchant.

## Consequences

- `active_subscriber_count`, `max_subscribers`, and `Subscribed` / `Charged` events cannot be inflated by a merchant subscribing to their own plan.
- Testing a plan end-to-end requires two distinct accounts (a merchant account and a subscriber account), which is standard on Stellar testnet and in Soroban unit tests.
- Frontends and SDKs should handle error code `25` (`SelfSubscription`) and disable or warn against subscribing from the plan's merchant address.

## Alternatives considered

- **Allow self-subscription and document the metric distortion.** Avoids needing a second test account, but leaves `active_subscriber_count`, `max_subscribers`, and indexer volume metrics open to zero-net-transfer noise.
- **Cancel existing subscriptions on `accept_merchant` if the nominee is subscribed.** Rejected because ADR 0009 specifies that plan transfers leave existing subscriptions untouched, and silently mutating subscriber state during a merchant action violates subscriber custody expectations.
