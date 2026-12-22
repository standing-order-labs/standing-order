# Mainnet readiness checklist

> **Status today: unaudited, testnet only.** `subscription-manager` has not had a security audit and must not hold or move real funds ([SECURITY.md](../SECURITY.md), [THREAT_MODEL.md](THREAT_MODEL.md#known-limitations)). This page lists what must be true before any mainnet deployment. Nothing here is done until it's ticked in a merged pull request.

Each item links to the document, issue or script that covers it, or says **not yet planned**. When you close an item, tick it and link the pull request. An item can also be closed by explicitly accepting the risk; record who accepted it and why. The v1.0 milestone in [ROADMAP.md](ROADMAP.md#v10---production) is gated on this list.

## Audit

- [ ] External security audit of `contracts/subscription-manager` at a tagged commit, with the report published in the repository. Roadmap v1.0; auditor and scope: **not yet planned**
- [ ] Every audit finding fixed, or accepted with its reasoning recorded in [THREAT_MODEL.md](THREAT_MODEL.md)
- [ ] The audited commit is the one that gets released and deployed (no unaudited changes in between)
- [ ] Rust dependency audit (`cargo deny` / `cargo audit`) runs in CI: [#13](https://github.com/standing-order-labs/standing-order/issues/13). npm dependencies are already audited weekly by [`.github/workflows/audit.yml`](../.github/workflows/audit.yml)
- [ ] Re-entrancy through a hostile token stays covered (threat 5, tested since #20)
- [ ] Arithmetic overflow in schedule math stays covered (threat 9): property tests and `overflow-checks = true` in the release profile

## Admin and key management

- [ ] Admin key held by a Stellar multisig (threat 7, today "accepted for testnet"): [#257](https://github.com/standing-order-labs/standing-order/issues/257)
- [ ] Admin transfer rehearsed with `nominate_admin` / `accept_admin` (two-step, [ADR 0006](adr/0006-minimal-admin-and-pause.md))
- [ ] Signers, their key storage and the signing threshold written down outside the repository: **not yet planned**
- [ ] Merchants told to use multisig or similarly protected keys before transferring plans (threat 13, [ADR 0009](adr/0009-two-step-plan-transfer.md))
- [ ] The keeper account is a dedicated hot wallet holding only fee money ([KEEPER_OPERATIONS.md](KEEPER_OPERATIONS.md#2-handle-and-rotate-the-key))

## Initialization

- [ ] Initialization front-running closed (threat 6, **open**): set the admin in a constructor instead of `init_admin`, [#112](https://github.com/standing-order-labs/standing-order/issues/112)
- [ ] Until then, `init_admin` and `allow_token` run in the same step as the deployment, as [RELEASING.md](RELEASING.md) step 7 and [`scripts/testnet-setup.sh`](../scripts/testnet-setup.sh) do for testnet. A mainnet version of the setup script: **not yet planned**
- [ ] `get_admin` checked right after deployment and the result recorded with the deployment

## Token vetting

- [ ] Allow-list policy written down: which tokens qualify, who reviews them, how one is removed (threat 4, [ADR 0007](adr/0007-token-allow-list.md)): **not yet planned**
- [ ] Each mainnet token reviewed as SEP-41 compliant, with no transfer hooks or admin powers that break the pull model ([ADR 0001](adr/0001-allowance-based-pull-model.md))
- [ ] Behavior of existing plans and subscriptions after `disallow_token` tested and matching the docs: [#114](https://github.com/standing-order-labs/standing-order/issues/114)
- [ ] Wallets and frontends revoke allowances after cancelling (threat 3): [ALLOWANCE_REVOCATION.md](ALLOWANCE_REVOCATION.md), [`scripts/revoke-allowance.sh`](../scripts/revoke-allowance.sh)
- [ ] Wallets show plan transfers to subscribers (threat 14): **not yet planned**

## Deployment and verification

- [ ] Release follows [RELEASING.md](RELEASING.md): versions bumped, CHANGELOG updated, CI green, tag on the merge commit
- [ ] Mainnet deploys the WASM **attached to the GitHub release**, not a local build ([VERIFYING_DEPLOYMENTS.md](VERIFYING_DEPLOYMENTS.md#deploy-the-released-artifact))
- [ ] `./scripts/verify-deployment.sh <contract-id> subscription_manager.optimized.wasm mainnet` prints `OK` ([`scripts/verify-deployment.sh`](../scripts/verify-deployment.sh))
- [ ] Mainnet contract ID, WASM hash and date recorded in a `docs/deployments/mainnet.md` like [deployments/testnet.md](deployments/testnet.md): **not yet planned**
- [ ] Storage TTL behavior and `bump_subscription` tested (threat 8): [#115](https://github.com/standing-order-labs/standing-order/issues/115)
- [ ] Stable ABI and semantic-versioning guarantees published (Roadmap v1.0): **not yet planned**

## Monitoring

- [ ] Contract events monitored: plan transfers (`PlanTransferred`), pause, allow-list changes. [EVENT_SCHEMA.md](EVENT_SCHEMA.md); guide: [#259](https://github.com/standing-order-labs/standing-order/issues/259)
- [ ] At least one keeper running continuously, with the alerts in [KEEPER_OPERATIONS.md](KEEPER_OPERATIONS.md#4-what-to-alert-on)
- [ ] Keeper alert when a subscription keeps failing: [#175](https://github.com/standing-order-labs/standing-order/issues/175)
- [ ] Keeper state recovery (`--reconcile`) working on mainnet RPC retention ([KEEPER_OPERATIONS.md](KEEPER_OPERATIONS.md#known-issues-as-of-this-writing))
- [ ] Admin and keeper account balances watched: **not yet planned**

## Incident response

- [ ] Pause runbook: who can pause, how, and what pausing blocks ([THREAT_MODEL.md](THREAT_MODEL.md#admin-powers), [ADR 0006](adr/0006-minimal-admin-and-pause.md)): [#256](https://github.com/standing-order-labs/standing-order/issues/256)
- [ ] Pause rehearsed on testnet with the mainnet multisig setup
- [ ] Vulnerability reports handled as [SECURITY.md](../SECURITY.md) describes, with a named contact and response time for mainnet
- [ ] Communication plan for merchants and subscribers during an incident: **not yet planned**
- [ ] Upgrade or migration path if a fix needs new code (today a fix means a new deployment and a migration): **not yet planned**
