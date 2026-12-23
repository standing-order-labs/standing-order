# Security considerations for subscribers

Subscribers keep custody of their tokens, but they authorize the
`subscription-manager` contract to pull later periods through a SEP-41
allowance. Read the [threat model](THREAT_MODEL.md) and the
[allowance revocation guide](ALLOWANCE_REVOCATION.md) before signing.

## Verify the contract and plan

Before approving an allowance or subscribing, confirm the network passphrase
and contract ID from a trusted deployment record. A contract ID from another
network or an unverified message is not interchangeable with the one you
intended to use.

Read `get_plan(plan_id)` and check all of these values in the wallet or
frontend: merchant address, token contract, amount in smallest units, billing
period, trial period and whether the plan is active. The first period is paid
immediately unless the plan has a trial. A later plan ownership transfer can
change the payee while leaving the terms unchanged; wallets should surface
`MerchantNominated` and `PlanTransferred` events and show the current merchant
before the next charge.

## Size the allowance deliberately

An allowance is the total future amount the contract may pull; it does not
include the first period paid by a normal `subscribe`. Choose an amount that
covers the intended number of periods, plus only the buffer you understand.
Never use an unlimited allowance for convenience. Choose an expiry ledger that
covers the intended window and review it as part of the subscription setup.

`subscribe_with_approval` combines a bounded approval and subscription under
one authorization tree, but it does not make an unbounded amount safe. The
token contract's decimals and the plan's smallest-unit amount must be compared
before signing.

## Cancel and revoke

`cancel(sub_id)` stops this contract from charging the subscription, but it does
not revoke the token allowance. Follow it with the token's
`approve(subscriber, subscription-manager, 0, live_until_ledger)` call as
described in [ALLOWANCE_REVOCATION.md](ALLOWANCE_REVOCATION.md). Cancel first,
then revoke: a keeper racing the two calls will see `SubscriptionNotActive`
rather than a payment attempt. Both calls are safe to retry.

If several active subscriptions use the same token and contract allowance,
revoking that shared allowance affects all of them. Review the other
subscriptions first and set a new bounded allowance only when you understand
the remaining exposure.

## Spot suspicious activity

Monitor `Charged`, `Cancelled`, `PlanTransferred` and `PlanDeactivated` events.
Unexpected charges, a new payee, a plan deactivation, or repeated payment
failures should be investigated immediately. A paused contract blocks new
subscriptions and charges, while cancellation remains available. A keeper is
permissionless and cannot change destination, amount or timing; its logs are
useful evidence but are not a substitute for reading on-chain state.

## Subscriber checklist

- [ ] Contract ID, network and passphrase came from a trusted deployment record.
- [ ] Merchant, token, amount, period, trial and active status match the offer.
- [ ] The allowance is bounded to the periods and amount I intend to authorize.
- [ ] The allowance expiry ledger is deliberate and not effectively unlimited.
- [ ] I know how to cancel and revoke the allowance for this token.
- [ ] I checked whether another active subscription shares this allowance.
- [ ] I can monitor charge, cancellation, transfer and pause signals.
- [ ] I will stop and investigate if the payee, token or amount changes unexpectedly.
