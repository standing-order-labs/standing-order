# Documentation

| Document | What it covers |
| -------- | -------------- |
| [API.md](API.md) | Every public contract function: caller, parameters, errors, events, pause behavior |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, storage layout, authorization model |
| [AUTHORIZATION.md](AUTHORIZATION.md) | Every public function's authorizer, pause behavior, errors, and events |
| [MONOREPO.md](MONOREPO.md) | Mermaid overview of contract, keeper, web, SDK, docs, and CI boundaries |
| [TIME_AND_STORAGE.md](TIME_AND_STORAGE.md) | Ledger timestamps, storage TTL and archival for newcomers |
| [STORAGE.md](STORAGE.md) | Every contract storage key, value type, scope and TTL behavior |
| [FLOWS.md](FLOWS.md) | Sequence diagrams for subscribe, charge, cancel and pause |
| [THREAT_MODEL.md](THREAT_MODEL.md) | Actors, trust assumptions, mitigations, open risks |
| [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) | Pausing, investigating and recovering from contract incidents |
| [ADMIN_MULTISIG.md](ADMIN_MULTISIG.md) | Creating and operating a multisig contract admin |
| [SECURITY_FOR_MERCHANTS.md](SECURITY_FOR_MERCHANTS.md) | Security guidance and checklist for plan publishers |
| [SECURITY_FOR_SUBSCRIBERS.md](SECURITY_FOR_SUBSCRIBERS.md) | Security guidance and checklist for allowance holders |
| [adr/](adr/README.md) | Design decisions and their trade-offs |
| [GLOSSARY.md](GLOSSARY.md) | Project terms |
| [EVENT_SCHEMA.md](EVENT_SCHEMA.md) | Contract events for indexers |
| [RESOURCE_USAGE.md](RESOURCE_USAGE.md) | CPU and memory baseline for `subscribe`, `charge` and `cancel` |
| [ALLOWANCE_REVOCATION.md](ALLOWANCE_REVOCATION.md) | Revoking token allowances after cancelling |
| [ALLOWANCE_COOKBOOK.md](ALLOWANCE_COOKBOOK.md) | Sizing a token allowance and its expiry ledger, with worked examples |
| [CLI_CHEATSHEET.md](CLI_CHEATSHEET.md) | One Stellar CLI example for every public contract function |
| [INTEGRATION.md](INTEGRATION.md) | Merchant integration walkthrough: create a plan, subscribe, run a keeper, cancel |
| [FAQ.md](FAQ.md) | Common questions |
| [LOCAL_NETWORK.md](LOCAL_NETWORK.md) | Running a standalone Stellar network and deploying locally |
| [DESIGN_ALTERNATIVES.md](DESIGN_ALTERNATIVES.md) | Allowance, vault and escrow design comparison |
| [SUBSCRIBER_GUIDE.md](SUBSCRIBER_GUIDE.md) | Subscriber allowance, status and cancellation safety |
| [WALLET_INTEGRATION.md](WALLET_INTEGRATION.md) | Wallet review, simulation and allowance-cleanup guidance |
| [CONTRIBUTING_GUIDE.md](CONTRIBUTING_GUIDE.md) | Contribution workflow |
| [FIRST_PULL_REQUEST.md](FIRST_PULL_REQUEST.md) | Fork, branch, check and open a first pull request |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Local setup, checks, troubleshooting |
| [KEEPER_OPERATIONS.md](KEEPER_OPERATIONS.md) | Running a keeper: funding, keys, logs, alerts, restarts, upgrades |
| [MONITORING.md](MONITORING.md) | Watching a deployment through contract events, and what to alert on |
| [UPGRADES.md](UPGRADES.md) | The no-upgrade policy, breaking changes and migration |
| [RELEASING.md](RELEASING.md) | Release process |
| [VERIFYING_DEPLOYMENTS.md](VERIFYING_DEPLOYMENTS.md) | Checking a deployed contract against a release |
| [MAINNET_READINESS.md](MAINNET_READINESS.md) | What must be true before mainnet |
| [ROADMAP.md](ROADMAP.md) | Planned work |
| [deployments/testnet.md](deployments/testnet.md) | Testnet contract IDs and setup |
| [TESTNET_WALKTHROUGH.md](TESTNET_WALKTHROUGH.md) | Exercising the deployed contract step by step: plan, subscribe, charge |
| [REVIEW_GUIDELINES.md](REVIEW_GUIDELINES.md) | What reviewers check in pull requests |
| [ISSUE_GUIDELINES.md](ISSUE_GUIDELINES.md) | How issues are written, sized and claimed |
| [PR_SECURITY.md](PR_SECURITY.md) | Checks and settings that protect against malicious pull requests |
| [../packages/sdk](../packages/sdk/README.md) | TypeScript SDK: generated client, testnet example, regenerating bindings |
