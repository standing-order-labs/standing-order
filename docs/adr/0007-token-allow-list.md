# ADR 0007: Default-deny token allow-list

**Status:** Accepted

## Context

Plans name a token contract address. An arbitrary address could be a malicious token that re-enters the contract, fails selectively or lies about balances.

## Decision

`create_plan` rejects tokens that the admin has not added with `allow_token`. `disallow_token` stops new plans from using a token.

## Consequences

- The realistic token surface is USDC- and EURC-style assets that the admin has vetted.
- The admin is trusted to choose tokens well, which is why the admin surface stays small (ADR 0006).
- Tests still cover a hostile allow-listed token that re-enters `charge`, because an allowed token can misbehave too.
