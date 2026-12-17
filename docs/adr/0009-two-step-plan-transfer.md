# ADR 0009: Two-step transfer of plan ownership

**Status:** Proposed (awaiting maintainer approval in #148)

## Context

A plan's `merchant` is fixed when the plan is created. It is the account that receives every payment and the only account that can manage the plan. A merchant who moves to a new account (a key rotation, a move to a multisig, a sale of the business) cannot take their plans along today. Their only option is to deactivate each plan and ask every subscriber to subscribe again, which loses subscribers and resets schedules.

Changing the merchant changes who gets paid, so the change has to be safe against typos, against an outsider forcing a plan on someone, and against surprise for subscribers.

## Decision

Add a nominate-and-accept transfer per plan, modelled on the existing admin transfer (`nominate_admin` / `accept_admin`):

| Function | Auth | Effect |
| -------- | ---- | ------ |
| `nominate_merchant(plan_id, new_merchant)` | current merchant | Stores `PendingMerchant(plan_id) = new_merchant`. Replaces any earlier nomination for the plan. Emits `MerchantNominated`. |
| `cancel_merchant_nomination(plan_id)` | current merchant | Removes the pending nomination. Emits `MerchantNominationCancelled`. |
| `accept_merchant(plan_id)` | the nominee | Sets `plan.merchant = nominee`, moves the plan from the old merchant's `PlansOf` index to the end of the new merchant's, and clears the nomination. Emits `PlanTransferred { from, to }`. |
| `get_pending_merchant(plan_id)` | none (read-only) | Returns the nominee, or `None`. |

Rules:

1. **Two signatures.** The current merchant signs the nomination and the nominee signs the acceptance. A typo or an address nobody controls can never become the merchant, and nobody can be made the merchant of a plan without signing for it.
2. **Only the latest nomination counts.** Nominating again replaces the pending nominee, so a mistaken nomination can be corrected without a separate cancel. The merchant can also withdraw it with `cancel_merchant_nomination`.
3. **Terms do not change.** The plan's token, amount, period, trial, cap and active flag are untouched, and existing subscriptions keep their `next_charge`, `charges` and status. Changing a plan's token, amount or period stays out of scope.
4. **Future payments follow the plan.** `charge` and `subscribe` already read `plan.merchant` at call time, so after acceptance every later payment, including the next charge of an existing subscription, goes to the new merchant. Payments made before acceptance stay with the old merchant. Nothing is back-dated or split.
5. **Control moves with ownership.** After acceptance only the new merchant can call `set_max_subscribers`, `set_trial_period`, `deactivate_plan` or `nominate_merchant` on the plan. The old merchant keeps nothing.
6. **Active plans only.** `nominate_merchant` and `accept_merchant` return `PlanInactive` for a deactivated plan, since a deactivated plan can never be charged again. If a plan is deactivated while a nomination is pending, acceptance fails and the merchant can still withdraw the nomination.
7. **Pause.** `nominate_merchant` and `accept_merchant` return `ContractPaused` while the contract is paused: a payee change waits until the incident is over. `cancel_merchant_nomination` stays open while paused, because it only removes a pending change, in the same way `cancel` stays open for subscribers.
8. **Errors.** `NoPendingMerchant` (23) when there is nothing to accept or withdraw; `NomineeIsMerchant` (24) when the merchant nominates themselves; `PlanNotFound` for an unknown plan. A signature from the wrong account fails the host's authorization check.

## Consequences

- **A stolen merchant key can now redirect revenue.** Before this change, someone holding a merchant's key could deactivate the merchant's plans or change their trial and cap, but payments still went to the merchant's account. Now they can nominate an account they control, accept, and receive every later charge. The subscriber's exposure does not grow (amount, period and allowance are unchanged), but the merchant can lose revenue. Merchants should protect their key as they would the receiving account itself, for example with a multisig. The `MerchantNominated` and `PlanTransferred` events let merchants and their tooling alert on any change they did not make.
- **Subscribers did not choose the new payee.** A subscriber agreed to the plan's terms with one merchant and may end up paying another. The terms themselves cannot change, the transfer is public through events and `get_plan`, and `cancel` (or `cancel_many`) always works, including while paused. Wallets and frontends should show the current merchant and surface `PlanTransferred` to subscribers.
- **Indexers must follow the new events.** Anything that maps plans to merchants has to apply `PlanTransferred`. `PlanCreated.merchant` is no longer the plan's merchant for its whole life.
- **`list_plans` order.** A received plan is appended to the new merchant's index, so the index is in order of creation or receipt, not plan id. Removing a plan from the old index is linear in the size of that merchant's index.
- **Pending nominations can expire.** `PendingMerchant(plan_id)` lives in persistent storage with the usual TTL (extended on read and write). A nomination left untouched for more than 30 days may be archived; acceptance then fails with `NoPendingMerchant` and the merchant nominates again. This fails safe: an archived nomination never transfers anything.
- **No time lock.** Acceptance takes effect immediately. A delay between acceptance and the first payment to the new merchant would give subscribers time to react, but it adds state and a second schedule to every plan. It can be added later if reviewers want it.

## Alternatives considered

- **One-step `set_merchant`.** Simpler, but a typo would send all future revenue to an address nobody controls, and plans could be pushed onto an account that never agreed. Rejected for the same reasons the admin transfer is two-step.
- **Admin-mediated transfer.** Would let a merchant recover from a lost key, but gives the admin power over merchant revenue, which ADR 0006 rules out.
- **Copy subscriptions to a new plan.** Would need every subscriber to sign again, which is exactly the problem this solves.
