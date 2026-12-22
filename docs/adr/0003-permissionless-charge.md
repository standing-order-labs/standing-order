# ADR 0003: Anyone may trigger `charge`

**Status:** Accepted

## Context

Charges must run on schedule. Restricting the caller to the merchant would make every merchant run infrastructure and would add an authorization path to get wrong.

## Decision

`charge` requires no authorization. Destination, amount and timing come from the plan and the subscription schedule, never from the caller.

## Consequences

- Merchants, subscribers or third-party keepers can all run billing, and the repository ships a reference keeper (`apps/keeper`).
- A malicious caller can only trigger a charge that is already due, so there is nothing to steal or redirect.
- Failed charges revert without changing state, so spamming `charge` costs the caller fees and nothing else.
