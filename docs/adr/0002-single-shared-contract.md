# ADR 0002: One shared contract for all merchants

**Status:** Accepted

## Context

Each merchant could deploy its own contract through a factory, or all merchants could share one contract with plans keyed by id.

## Decision

Deploy a single `subscription-manager` contract that stores every merchant's plans and subscriptions.

## Consequences

- One deployment to audit and monitor, and cheaper onboarding for merchants.
- State grows with usage, so entries need TTL management (`bump_subscription`) and list functions need pagination.
- A bug or pause affects every merchant at once, which is why the admin can pause the contract (see ADR 0006).
- A factory model remains possible later if per-merchant isolation becomes a requirement.
