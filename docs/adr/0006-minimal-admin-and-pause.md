# ADR 0006: Minimal admin and pause model

- **Status:** Accepted
- **Date:** 2026-12-22
- **Decision:** Keep a narrow, two-step admin role and a pause switch; do not add
  contract upgradeability in v0.1.

## Context

Standing Order moves tokens directly from subscribers to merchants. An admin
must therefore not be able to change a plan, take custody of funds, or rewrite
the contract's rules after users have subscribed. The operational emergency
control that is useful today is a pause for new plans, subscriptions and
charges; cancellation remains available to subscribers.

## Decision details

The initial admin is set once with `init_admin`. Rotation is a two-step
`nominate_admin` / `accept_admin` flow so a typo or an accidental signature
does not silently transfer control. The admin may `pause` and `unpause`, and
manage the token allow-list. No upgrade entrypoint or proxy is present.

## Consequences and migration

The deployed code and storage layout are immutable. A bug fix or breaking
interface change requires deploying a new `subscription-manager` contract and
asking subscribers to approve the new contract and subscribe again. Merchants
must publish replacement plans; existing subscriptions continue to exist on
the old contract until they are cancelled or naturally stopped. A migration
tool must preserve an explicit mapping from old plan/subscription IDs to new
IDs and must never move funds without the subscriber's authorization.

Before considering upgradeability, a future design must have a reviewed
storage-version protocol, an explicit admin trust model, a timelock and
rollback story, a migration test for every persistent key, and a documented
way for subscribers to opt out. Adding an upgrade key merely to avoid a redeploy
would violate the custody and auditability goals of this release.
