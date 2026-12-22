# Monorepo architecture

Standing Order keeps the on-chain contract, the permissionless keeper, the web
experience and operational documentation in one repository. The diagram shows
the current data flow and the planned SDK boundary.

```mermaid
flowchart LR
  subgraph OnChain[On-chain]
    Contract[subscription-manager\nSoroban contract]
    Token[SEP-41 token\nallowances and transfers]
  end

  RPC[Soroban RPC]
  Keeper[apps/keeper\nevent cursor + due checks]
  Web[apps/web\nplanned web experience]
  SDK[packages/sdk\nplanned generated bindings]
  Docs[docs\nguides and ADRs]
  CI[.github/workflows\nchecks and releases]

  Web --> SDK
  SDK --> RPC
  SDK --> Contract
  Keeper --> RPC
  RPC --> Contract
  Contract --> Token
  Keeper -->|permissionless charge| Contract
  Docs -. integration guidance .-> Web
  Docs -. operations guidance .-> Keeper
  CI -->|build and test| Contract
  CI -->|build and lint| Keeper
```

## Components

- **`contracts/subscription-manager`** is the source of truth for plans,
  subscriptions, allowance-based payments, pausing and emitted lifecycle
  events. It runs on Soroban and does not trust the keeper for authorization.
- **`apps/keeper`** is an off-chain worker. It follows contract events with a
  durable cursor, simulates `is_due`, and submits permissionless `charge`
  transactions. Its state file and fee-paying account are operational
  concerns, not contract state.
- **`apps/web`** is the planned subscriber/merchant web application. It should
  use the same contract interface and network configuration rather than
  duplicating contract rules in a backend.
- **`packages/sdk`** is the planned integration boundary for generated bindings
  and typed helpers. Until it exists, examples use the Stellar CLI and the
  contract's public methods directly.
- **`docs`** contains the threat model, event schema, runbooks and decision
  records. Documentation describes the deployed interfaces; it does not create
  an additional runtime dependency.
- **CI** builds and tests the Rust contract and keeper independently, applies
  path-specific checks and publishes the artifacts needed for deployment.

## Data flow and trust boundaries

1. A merchant creates a plan and a subscriber authorizes the token allowance
   through a wallet.
2. The contract records plan/subscription state and emits events.
3. The keeper reads those events through Soroban RPC, maintains its local
   candidate index and submits a `charge` when `is_due` says a subscription is
   ready.
4. The contract enforces allowance, pause and payment rules; a keeper failure
   cannot authorize a charge that the contract would reject.
5. The web app and future SDK read the same contract state and event schema.

RPC is an availability and retention dependency. The keeper's event-driven
index therefore has a reconciliation fallback; see [ADR 0011](adr/0009-event-driven-keeper-index.md)
and [ADR 0008](adr/0008-monorepo-layout.md).

## Repository boundaries

The contract must remain deployable without the web app or keeper. The keeper
must be restartable with only its configuration, RPC access and persisted state.
Web and SDK work may evolve independently as long as public contract methods,
events and network passphrases remain compatible. CI should keep these
boundaries explicit by running the smallest relevant checks for each path.
