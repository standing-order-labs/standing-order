# Wallet integration notes

Wallets are the last review surface before a subscriber authorizes recurring
spending. Standing Order's contract uses a bounded token allowance: the wallet
should make the contract, token, amount, period and allowance visible before the
user signs. The contract is testnet-only and unaudited in the current release;
display that status clearly.

## Before signing

Show a confirmation summary with:

- the network and contract ID, with a copy action and an explorer link;
- the subscriber/source address and the token contract plus issuer where available;
- the human amount and raw smallest-unit amount, including token decimals;
- the plan period and whether the first period is charged now or deferred by a trial;
- the finite total allowance, its `live_until_ledger`, and an approximate expiry time;
- the expected merchant/destination and the network transaction fee;
- a warning that `charge` can be submitted by anyone once due, within the allowance.

Reject or require explicit correction for a missing contract ID, wrong network,
invalid address, non-positive amount, unlimited allowance, an allowance that does
not cover the user's intended number of periods, or a stale expiration ledger.
Never replace an address or token silently from URL or untrusted metadata.

## Simulate before signing

Use the wallet/provider simulation path for the exact transaction and network
before opening the wallet prompt. Treat simulation as a preview, not proof that a
future `charge` will succeed: balance, allowance and token policy can change.
Show simulation failures in plain language and keep the user on the review screen.
For `subscribe_with_approval`, make the authorization tree explicit: the subscriber
approves the bounded token allowance and invokes the subscription contract. For a
two-transaction flow, simulate and review the token `approve` and subscription
calls separately.

The first period normally transfers immediately during `subscribe`; a free-trial
plan defers it. Do not describe a successful subscription as “fully paid” when a
trial is active.

## After signing and during the subscription

Wait for confirmation and retain the transaction hash and returned `sub_id`.
Read `get_subscription(sub_id)` and `get_subscription_status(sub_id)` after the
write. Display the stored merchant, token, status, charge count and `next_charge`.
Use `is_due(sub_id)` for the current due check; it returns false while paused and
does not check the subscriber's future balance or allowance.

Display the next charge in the user's local timezone while retaining the ledger
timestamp/sequence or source value for auditability. State that a keeper may call
`charge` and that a missed schedule is skipped rather than back-billed. A failed
charge leaves the subscription active and unchanged; surface the likely balance,
allowance or expiry cause and offer a safe retry after the user fixes it.

## Cancel and allowance cleanup

Make `cancel(sub_id)` easy to find and explain that it works while the contract is
paused. After cancellation, offer the token allowance cleanup described in
[`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md). Cancellation does not revoke
the allowance because the allowance belongs to the token contract, and one
allowance may be shared by several subscriptions using the same token. Ask the
user to confirm that no other active subscription needs it before setting it to
zero.

## Wallet checklist

- Validate the network passphrase and contract ID against the configured deployment.
- Resolve and validate the token contract; show issuer and decimals when available.
- Decode and display every operation before signing; do not hide a second operation.
- Show finite amount, period, allowance and expiry in both raw and human units.
- Simulate the exact transaction and label simulation as a prediction.
- Poll confirmation and read the subscription again after success.
- Make `is_due`, status, next charge and cancellation available without a signature.
- Explain `PaymentFailed`, `NotDue`, paused and inactive states without suggesting a
  payment was made when no `Charged` event exists.
- Link indexers to [`EVENT_SCHEMA.md`](EVENT_SCHEMA.md) and API consumers to
  [`API.md`](API.md) rather than guessing event field order.

The event schema is the source of truth for `Subscribed`, `Charged`, `Cancelled`
and plan events. Keep integrations tolerant of new events and preserve decimal
precision for `u64` and `i128` fields.
