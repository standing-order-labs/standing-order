# ADR 0004: Skip missed periods instead of back-billing

**Status:** Accepted

## Context

If no keeper charges a subscription for several periods, the contract could bill all missed periods at once or only the current one.

## Decision

A late charge bills a single period and moves the schedule forward to one period after the charge time. Missed periods are not collected.

## Consequences

- Keeper downtime cannot cause a surprise multi-period charge.
- Merchants may lose revenue for periods that no keeper covered, so they should run or fund a keeper.
- Schedule math stays simple and is covered by property tests.
