# Mainnet readiness

**Status:** unaudited and testnet only. Standing Order has not been audited, there is no mainnet deployment, and it must not hold real funds. See [SECURITY.md](../SECURITY.md) and [THREAT_MODEL.md](THREAT_MODEL.md).

Keep each item open until the release record links to evidence or a written risk acceptance. A tracking issue records planned work. Completion needs a report, transaction, WASM hash, dashboard or runbook. Items marked **not yet planned** have no tracking issue or implementation plan linked here.

## Audit

- [ ] External security audit of the contract and the keeper by an independent firm, with the report published ([ROADMAP.md](ROADMAP.md) v1.0)
- [ ] Every audit finding fixed or accepted in writing (**not yet planned**)
- [ ] Panic paths reviewed and avoidable panics replaced with typed errors ([#153](https://github.com/standing-order-labs/standing-order/issues/153))
- [ ] Pagination fuzzed with arbitrary start and limit values ([#154](https://github.com/standing-order-labs/standing-order/issues/154))
- [ ] Every error variant reachable and covered by tests ([#132](https://github.com/standing-order-labs/standing-order/issues/132))
- [ ] Property tests over random subscribe, charge and cancel sequences keep the invariants ([#144](https://github.com/standing-order-labs/standing-order/issues/144))
- [ ] CPU and memory cost of `list_plans` and `list_subscriptions` measured with 1,000 entries ([#152](https://github.com/standing-order-labs/standing-order/issues/152))
- [ ] Rust dependency advisories checked in CI ([#13](https://github.com/standing-order-labs/standing-order/issues/13)); the npm audit already runs in [audit.yml](../.github/workflows/audit.yml)
- [ ] Test coverage measured and reviewed ([#14](https://github.com/standing-order-labs/standing-order/issues/14))

## Admin and key management

- [ ] The admin is a multisig or otherwise protected account, not a single hot key ([ADR 0006](adr/0006-minimal-admin-and-pause.md), [THREAT_MODEL.md](THREAT_MODEL.md) item 7)
- [ ] Admin transfer is rehearsed end to end with `nominate_admin` and `accept_admin` ([ADR 0006](adr/0006-minimal-admin-and-pause.md))
- [ ] Deployer, admin and keeper keys are separate, backed up and documented; no key or `.env` file is in the repository ([SECURITY.md](../SECURITY.md))
- [ ] Keeper logs redact secret keys and seed-shaped strings ([#68](https://github.com/standing-order-labs/standing-order/issues/68))
- [ ] Merchants and wallets surface plan transfers, which take effect as soon as the nominee accepts ([ADR 0009](adr/0009-two-step-plan-transfer.md), [THREAT_MODEL.md](THREAT_MODEL.md) item 13)

## Initialization

- [ ] The testnet rehearsal records both deployment and `init_admin` transactions and verifies the intended admin ([deployments/testnet.md](deployments/testnet.md), [RELEASING.md](RELEASING.md) step 7).
- [ ] Admin setup is atomic with deployment ([#112](https://github.com/standing-order-labs/standing-order/issues/112)). The current procedure calls `init_admin` separately, leaving [risk 6](THREAT_MODEL.md) open even if that call follows deployment immediately.
- [ ] Every payment token is allow-listed with `allow_token` before any plan is created ([deployments/testnet.md](deployments/testnet.md))
- [ ] `get_admin` and the allowed tokens are read back and recorded after setup ([deployments/testnet.md](deployments/testnet.md))
- [ ] The one-command setup ([testnet-setup.sh](../scripts/testnet-setup.sh)) is reviewed against the manual steps ([deployments/testnet.md](deployments/testnet.md))

## Token vetting

- [ ] Each allow-listed token is vetted for SEP-41 behavior, issuer, freeze and clawback powers, and decimals ([ADR 0007](adr/0007-token-allow-list.md), [THREAT_MODEL.md](THREAT_MODEL.md) item 4)
- [ ] The effect of `disallow_token` on existing plans and subscriptions is reviewed and documented ([#114](https://github.com/standing-order-labs/standing-order/issues/114), [THREAT_MODEL.md](THREAT_MODEL.md) known limitations)

## Deployment and verification

- [ ] The release WASM is built in CI and attached to the GitHub release with its SHA-256 ([VERIFYING_DEPLOYMENTS.md](VERIFYING_DEPLOYMENTS.md), [release.yml](../.github/workflows/release.yml))
- [ ] The deployed contract matches the released WASM byte for byte ([verify-deployment.sh](../scripts/verify-deployment.sh), [VERIFYING_DEPLOYMENTS.md](VERIFYING_DEPLOYMENTS.md))
- [ ] The deployment is recorded with contract ID, WASM hash and date ([deployments/testnet.md](deployments/testnet.md); a mainnet record does not exist yet - **not yet planned**)
- [ ] `version()` matches the workspace version ([#131](https://github.com/standing-order-labs/standing-order/issues/131))
- [ ] A WASM size budget is enforced in CI ([#12](https://github.com/standing-order-labs/standing-order/issues/12))
- [ ] The keeper refuses an RPC endpoint that does not match `NETWORK_PASSPHRASE` ([#157](https://github.com/standing-order-labs/standing-order/issues/157))
- [ ] [deploy.sh](../scripts/deploy.sh) is exercised with `mainnet` and stops pointing operators at testnet-only scripts (**not yet planned**)

## Monitoring

- [ ] The keeper exposes metrics and a health endpoint ([#41](https://github.com/standing-order-labs/standing-order/issues/41))
- [ ] The keeper warns when its account balance is low ([#158](https://github.com/standing-order-labs/standing-order/issues/158))
- [ ] Failed charges are recorded durably and repeated failures alert ([#110](https://github.com/standing-order-labs/standing-order/issues/110), [#175](https://github.com/standing-order-labs/standing-order/issues/175))
- [ ] A keeper operations runbook exists ([#122](https://github.com/standing-order-labs/standing-order/issues/122))
- [ ] Contract events are indexed and alerted on ([EVENT_SCHEMA.md](EVENT_SCHEMA.md))
- [ ] Alerts cover `TokenAllowed` and `TokenDisallowed`. Pause, unpause and admin transfers also need monitoring because they currently emit no events (**not yet planned**, see [events.rs](../contracts/subscription-manager/src/events.rs)).

## Incident response

- [ ] A written incident response plan names roles, contacts, severity levels and communication channels (**not yet planned**)
- [ ] Pause and unpause are rehearsed on testnet, and the team knows `cancel` and `cancel_many` keep working while paused ([ADR 0006](adr/0006-minimal-admin-and-pause.md), [THREAT_MODEL.md](THREAT_MODEL.md) admin powers)
- [ ] The keeper finishes its in-flight charge before shutting down ([#155](https://github.com/standing-order-labs/standing-order/issues/155))
- [ ] Private vulnerability reports are monitored ([SECURITY.md](../SECURITY.md))

## Risks to revisit before mainnet

Record a decision for each open, accepted or client-side risk below. The item numbers refer to [THREAT_MODEL.md](THREAT_MODEL.md).

| Risk | Decision needed |
| --- | --- |
| Item 3: allowance outlives a cancellation | Define when wallets should revoke the [shared allowance](ALLOWANCE_REVOCATION.md) and how they check for other active subscriptions first |
| Item 6: admin initialization front-running | Close it with [#112](https://github.com/standing-order-labs/standing-order/issues/112), or accept it in writing |
| Item 7: admin key compromise | Choose the multisig setup |
| Item 11: timestamp manipulation | Review the one-hour minimum period and document whether the remaining timestamp risk is acceptable |
| Item 13: stolen merchant key | Decide whether subscribers get a transfer notice |
| Item 14: subscribers pay a merchant they did not choose | Decide what wallets must show |
| Plan transfer has no time lock ([ADR 0009](adr/0009-two-step-plan-transfer.md)) | Decide whether a delay is needed |
