# ADR 0005: Pay the first period at `subscribe`

**Status:** Accepted

## Context

A subscription could start unpaid and wait for the first `charge`, or collect the first payment when the subscriber signs up.

## Decision

`subscribe` transfers the first period directly from subscriber to merchant. Plans with a free trial change when the first payment is due; see `docs/ARCHITECTURE.md` for the exact rules.

## Consequences

- The merchant is paid immediately and the subscriber's balance is verified up front.
- The subscriber signs a real payment at subscribe time, which makes the first charge unambiguous.
- Subscribers still need a separate allowance for later periods until the combined approve-and-subscribe change lands.
