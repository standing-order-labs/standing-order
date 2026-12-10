# ADR 0006: A minimal admin that cannot touch funds

**Status:** Accepted

## Context

A shared contract needs an emergency stop and a way to restrict tokens. Powerful admins (upgrades, fund access) add trust assumptions that are hard to audit.

## Decision

Keep the admin small: initialize once, transfer in two steps, pause and unpause, and manage the token allow-list. While paused, `create_plan`, `subscribe` and `charge` are blocked; `cancel` always works. The admin cannot move funds, edit plans or edit subscriptions, and there is no upgrade path.

## Consequences

- A compromised admin can pause the contract or change the allow-list for new plans, but cannot take funds.
- Initialization is a separate call after deployment, so the first caller becomes admin. Moving this into a constructor is planned (see `docs/THREAT_MODEL.md`, item 6).
- Mainnet should use a multisig or similarly protected admin address.
