# ADR 0001: Pull payments through token allowances

**Status:** Accepted

## Context

Recurring payments need the subscriber to authorize future charges without signing every time. The options are a pre-funded vault, an escrow, or a token allowance that lets the contract pull from the subscriber's own account.

## Decision

Use the SEP-41 allowance mechanism: the subscriber calls `approve` for the contract, and `charge` uses `transfer_from` to move funds straight from subscriber to merchant.

## Consequences

- The contract never holds a balance, so there is no custody risk.
- Total exposure is capped by the allowance, which expires at the ledger the subscriber chose.
- Subscribers must approve separately from subscribing; combining the two is tracked as an enhancement.
- Cancelling stops charges in this contract but does not revoke the allowance on the token, so clients should revoke it (see `docs/ALLOWANCE_REVOCATION.md`).
- A charge fails with `PaymentFailed` when balance or allowance is insufficient.
