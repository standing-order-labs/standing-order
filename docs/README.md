# Documentation

| Document | What it covers |
| -------- | -------------- |
| [API.md](API.md) | Every public contract function: caller, parameters, errors, events, pause behavior |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, storage layout, authorization model |
| [FLOWS.md](FLOWS.md) | Sequence diagrams for subscribe, charge, cancel and pause |
| [THREAT_MODEL.md](THREAT_MODEL.md) | Actors, trust assumptions, mitigations, open risks |
| [adr/](adr/README.md) | Design decisions and their trade-offs |
| [GLOSSARY.md](GLOSSARY.md) | Project terms |
| [EVENT_SCHEMA.md](EVENT_SCHEMA.md) | Contract events for indexers |
| [RESOURCE_USAGE.md](RESOURCE_USAGE.md) | CPU and memory baseline for `subscribe`, `charge` and `cancel` |
| [ALLOWANCE_REVOCATION.md](ALLOWANCE_REVOCATION.md) | Revoking token allowances after cancelling |
| [INTEGRATION.md](INTEGRATION.md) | Merchant integration walkthrough: create a plan, subscribe, run a keeper, cancel |
| [FAQ.md](FAQ.md) | Common questions |
| [LOCAL_NETWORK.md](LOCAL_NETWORK.md) | Running a standalone Stellar network and deploying locally |
| [DESIGN_ALTERNATIVES.md](DESIGN_ALTERNATIVES.md) | Allowance, vault and escrow design comparison |
| [SUBSCRIBER_GUIDE.md](SUBSCRIBER_GUIDE.md) | Subscriber allowance, status and cancellation safety |
| [WALLET_INTEGRATION.md](WALLET_INTEGRATION.md) | Wallet review, simulation and allowance-cleanup guidance |
| [CONTRIBUTING_GUIDE.md](CONTRIBUTING_GUIDE.md) | Contribution workflow |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Local setup, checks, troubleshooting |
| [KEEPER_OPERATIONS.md](KEEPER_OPERATIONS.md) | Running a keeper: funding, keys, logs, alerts, restarts, upgrades |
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
