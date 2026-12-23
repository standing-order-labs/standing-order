# ADR 0006: A minimal admin that cannot touch funds

**Status:** Accepted

## Context

A shared contract needs an emergency stop and a way to restrict tokens. Powerful admins (upgrades, fund access) add trust assumptions that are hard to audit.

## Decision

Keep the admin small: set once in the constructor at deployment, transfer in two steps, pause and unpause, and manage the token allow-list. While paused, `create_plan`, `subscribe` and `charge` are blocked; `cancel` always works. The admin cannot move funds, edit plans or edit subscriptions, and there is no upgrade path.

**Breaking change:** the admin used to be set by a separate `init_admin` call after deployment, which left a window where anyone could front-run it and claim the role first (`docs/THREAT_MODEL.md`, item 6). It is now a constructor argument, set atomically in the same transaction as deployment; `init_admin` no longer exists. Deployment and setup tooling (`scripts/deploy.sh`, `scripts/testnet-setup.sh`) were updated accordingly, and the previous error code 10 (`AdminAlreadyInitialized`) is retired, not reused.

## Consequences

- A compromised admin can pause the contract or change the allow-list for new plans, but cannot take funds.
- There is no longer any window between deployment and admin assignment, and no entry point to reset the admin outside the two-step `nominate_admin` / `accept_admin` transfer.
- Mainnet should use a multisig or similarly protected admin address, supplied as the constructor argument at deployment.
- The deployed code and storage layout are immutable. A bug fix or breaking interface change means deploying a new contract and asking subscribers to approve it and subscribe again; see [UPGRADES.md](../UPGRADES.md).
- Before considering upgradeability, a future design must have a reviewed storage-version protocol, an explicit admin trust model, a timelock and rollback story, a migration test for every persistent key, and a documented way for subscribers to opt out.
