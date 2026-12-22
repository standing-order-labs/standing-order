# Upgrade and migration policy

## Current policy: no in-place upgrades

The `subscription-manager` contract has no upgrade entrypoint, proxy, or admin
key that can replace its WASM. This is intentional for v0.1: subscribers can
reason about the code they approved, and an administrator cannot silently alter
payment amounts, destinations, schedules, or token calls. The admin role is
limited to pause and token allow-list operations; see [ADR 0006](adr/0006-minimal-admin-and-pause.md).

## What counts as a breaking change

A change is breaking when it changes a public function's name, argument or
return shape; changes error semantics; changes event topics or data; changes
the meaning of a stored `Plan` or `Subscription`; or changes authorization,
timing, token-transfer, or cancellation behavior. Adding an optional read-only
view can be compatible, but clients should still pin the deployed contract ID
and interface they use.

The storage layout is part of the migration surface. Persistent `Plan`, `Sub`,
merchant/subscriber indexes, allow-list entries and instance admin/pause state
cannot be rewritten by a new WASM because no upgrade path exists. A new
contract must treat the old contract as an input, not assume its IDs or storage
keys can be copied directly.

## Migration approach

1. Publish and verify a new contract ID and WASM hash on the target network.
2. Publish a mapping of old plan IDs to replacement plans, including token,
   amount, period, trial and merchant addresses.
3. Ask each subscriber to revoke the old contract's allowance and approve the
   new contract. The migration cannot transfer a subscriber's funds or sign on
   their behalf.
4. Have each subscriber call `subscribe` on the replacement plan. A migration
   tool may prepare transactions, but the subscriber remains the signer.
5. Keep the old contract available for `get_plan`, `get_subscription`,
   cancellation and historical event queries. Do not delete or conceal the
   old deployment record.
6. Monitor both contracts during the cutover and record the old-to-new ID map
   for support and accounting.

This process may overlap billing windows. Operators should choose a cutover
ledger, communicate whether the first replacement period is a trial, and avoid
calling `charge` on both contracts for the same business period.

## Before upgradeability is reconsidered

Upgradeability should not be introduced until there is a reviewed storage
version/migration protocol, explicit and rotatable authority, a timelock and
multisig policy, rollback and pause semantics, audited authorization checks,
and integration tests proving old subscriptions retain their exact payment
invariants. The design must also explain how a subscriber can inspect and
reject a proposed code change. Until those conditions are met, redeploying and
migrating is the safer supported path.
