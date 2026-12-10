# Frequently Asked Questions

Short, factual answers about how the `subscription-manager` contract behaves today (v0.2.0). Each answer is confirmed against [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) and the contract source in [`contracts/subscription-manager/src/lib.rs`](../contracts/subscription-manager/src/lib.rs). This page documents the current contract, not planned roadmap work.

---

## Who pays the transaction fees?

The account that submits each Stellar transaction pays the network fee for that transaction. The `subscription-manager` contract has no fee mechanism and takes no cut: every payment moves the plan's `amount` directly from the subscriber to the merchant via the plan's SEP-41 token.

In practice:

- On `subscribe`, the subscriber submits and pays the fee.
- On `charge`, whoever calls it (a keeper bot, the merchant, or the subscriber) submits and pays the fee.
- On `cancel`, the subscriber submits and pays the fee.

The merchant never pays a fee unless they are the one submitting the transaction.

---

## What happens if the subscriber has insufficient balance or allowance when `charge` runs?

`charge` calls the token's `transfer_from` using the allowance the subscriber granted to the contract. If the token call fails — because the balance is too low, the allowance is too low or has expired, or the token rejects the transfer for any other reason — `charge` returns `PaymentFailed` (error code `8`).

No state changes: the subscription's `charges` counter, `next_charge`, and status stay exactly as they were, and the token transfer itself is rolled back. The subscription stays `Active`, so the next successful `charge` (once funds or allowance are available) processes one payment and advances the schedule, skipping any missed periods (see below).

---

## How does a subscriber cancel a subscription?

Call `cancel(sub_id)` as the subscription's subscriber. The call:

1. Requires the subscriber's authorization.
2. Sets `Subscription.status` to `Cancelled` and decrements the plan's active-subscriber counter.
3. Emits a `Cancelled { sub_id }` event.

`cancel` is always allowed, including while the contract is paused. A subscription that is already cancelled returns `SubscriptionNotActive` (error code `6`) on a second call.

Cancelling stops future charges from this contract, but it does **not** revoke the token allowance — see the next entry.

---

## Does cancelling revoke the token allowance?

No. `cancel` only marks the subscription `Cancelled` in this contract; the allowance lives in the SEP-41 token contract and is not touched. A leftover allowance is authorization the subscriber no longer needs and should be cleared explicitly.

After `cancel(sub_id)` succeeds, the subscriber should call `approve(subscriber, <subscription-manager>, 0, live_until_ledger)` on the plan's token. Details, a step-by-step table, and a reference script are in [`docs/ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md).

If the subscriber has other active subscriptions on the same contract and token, they all draw from that one shared allowance, so revoke it only once no other active subscription needs it.

---

## What happens if a payment is missed?

Missed periods are skipped, never back-billed. `charge` pulls at most one payment per call: after a successful charge, `next_charge` advances by one `period`; if that date is still in the past (the keeper was offline for multiple periods), it resets to `now + period` so the schedule resumes from the present instead of catching up. A long gap therefore results in a single payment, not one per missed period.

This is deliberate: it prevents surprise multi-month charges after keeper downtime. A subscription that is due keeps `is_due(sub_id)` returning `true` until someone calls `charge` (or the subscriber cancels).

---

## Who can call `charge`?

Anyone. `charge` is permissionless — a keeper bot, the merchant, the subscriber, or any other account can call it once the subscription is due.

That is safe because the caller does not control any of the payment parameters: the amount, the destination (the plan's merchant), and the timing (the plan's schedule) are all fixed by the plan and the subscription. A caller cannot redirect funds, change the amount, or force an early charge.

The admin cannot block an individual `charge` beyond the global `pause` switch, and cannot change a plan or the schedule.

---

## When is the first payment taken?

It depends on whether the plan has a free trial:

- **No trial (the default, `trial_period == 0`):** the first period is paid inside `subscribe`, directly to the merchant, and `charges` starts at `1` with `next_charge = subscribe_time + period`. The subscriber's balance is verified up front.
- **With a trial (`trial_period > 0`):** `subscribe` moves no funds, `charges` starts at `0`, and `next_charge = subscribe_time + trial_period`. The first payment is pulled by `charge` once the trial ends. Cancelling during the trial means nothing is ever charged.

The merchant sets the trial with `set_trial_period(plan_id, trial_period)` (the plan must be active). It applies only to new subscriptions; existing subscriptions keep the schedule they were created with.

---

## What happens when a merchant deactivates a plan?

`deactivate_plan(plan_id)` sets the plan's `active` field to `false` and emits `PlanDeactivated { plan_id }`. After that:

- `subscribe` to that plan returns `PlanInactive` (error code `4`).
- `charge` for any subscription on that plan returns `PlanInactive`.
- Existing subscriptions remain `Active` in storage and can still be cancelled by their subscribers.

Deactivation stops new business without touching existing subscriptions' on-chain state. The merchant can also deactivate while paused.
