# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The SDK bindings, documentation and keeper examples use the v0.3.0 testnet contract. The bindings gain the ten functions added since v0.2.0.

### Security

- `axios` 1.21.0 and `semver` 7.8.6 through npm overrides, because the Stellar packages pin vulnerable versions.

## [0.3.0] - 2026-12-23

This release changes the contract interface and has a new testnet contract. `version()` returns `3`. There is no in-place upgrade: see [docs/UPGRADES.md](docs/UPGRADES.md) for how to move plans and subscribers to a new deployment.

### Removed

- **Breaking:** `init_admin`. The constructor now sets the admin when the contract is deployed, so `stellar contract deploy` needs `-- --admin <ADDRESS>`. This closes the window in which someone else could claim the admin role. Error code 10 (`AdminAlreadyInitialized`) is retired and will not be reused (#223).

### Changed

- **Breaking:** a second active subscription to the same plan by the same subscriber is rejected with `DuplicateActiveSubscription` (20). Subscribing again after a cancel still works (#54).
- **Breaking:** merchants cannot subscribe to their own plans: `SelfSubscription` (26), recorded in ADR 0010 (#265).
- **Breaking:** `create_plan` rejects periods longer than `MAX_PERIOD_SECS` (ten 365-day years) with `InvalidPeriod` (#176).
- When a plan or subscription id counter is exhausted, the contract returns `IdExhausted` (25) instead of panicking (#270).
- `version()` returned `1` in the v0.2.0 tag and `2` in the v0.2.0 testnet deployment. It is `3` from this release (#61, #292).

### Added

#### Contract

- `subscribe_with_approval` approves a bounded allowance and subscribes under one authorization (#56).
- `charge_many` tries up to 25 charges in one call and returns a result for each (#58).
- `cancel_many` cancels up to 25 of one subscriber's subscriptions, all or nothing (#176).
- Two-step plan transfer: `nominate_merchant`, `cancel_merchant_nomination`, `accept_merchant` and `get_pending_merchant`, with three new events. Existing subscriptions keep their terms and later charges pay the new merchant (#176).
- `get_subscription_status` reports whether a subscription is active, due, cancelled or paused (#185).
- `set_plan_metadata_hash` and `get_plan_metadata_hash` let a merchant publish a hash of a plan's off-chain terms (#223).

#### Keeper

- `--dry-run` flag (#94), which now simulates each charge and reports the expected result (#274).
- Startup validation of the contract id and key (#83), a startup summary without secrets (#267), and a check that the RPC serves the configured network (#235).
- Retries with backoff for temporary RPC errors (#213), structured metrics and a `/healthz` endpoint (#214), and secret redaction in logs (#221).
- Configurable fee and transaction timeout. `NotDue` is treated as harmless, so several keepers can run side by side (#225).
- An optional outcome log for failed checks and charges, with optional signatures (#223).
- Graceful shutdown that finishes the charge in progress (#268).
- Low-balance warning, `--json-summary` and `LOG_LEVEL` (#235).
- Exit codes for `--once`, poll jitter, backoff for subscriptions that keep failing, and state pruning (#236).
- Versioned state files that are written atomically, and a non-root Docker image with a health check (#272).
- Several contracts in one process with `CONTRACT_IDS` (#274).
- Version and commit in the startup log, and an optional webhook for repeated failures (#275).
- Docker Compose, Kubernetes CronJob and GitHub Actions examples (#273).

#### Web demo

- Next.js app (#91) with a Freighter connection and a read-only plan viewer (#232).
- Contract version and admin read from the chain, a copy button, a docs page and Playwright smoke tests (#220).
- Subscription lookup by id (#264), a network status page and social preview images (#227).
- Allow-list check, English and Spanish content, and search metadata (#226).
- Try-it page, a 320px layout fix and automated accessibility checks (#228).
- `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_NETWORK_PASSPHRASE`, validated at build time (#212).
- Error boundary and custom 404 page (#278), Lighthouse budgets (#280), and a reusable transaction status component (#291).

#### SDK and React hooks

- `@standing-order/sdk`: TypeScript bindings generated from the contract (#262), with named contract errors, an allowance and subscribe helper, and runnable examples (#271).
- ES module and CommonJS builds, and the `@standing-order/react` hooks package (#227).
- API reference generation, a release tarball, RPC tests and a check for stale bindings (#229).

#### Scripts and CI

- `scripts/testnet-setup.sh` (#84), `scripts/verify-deployment.sh`, and a release workflow that builds the WASM (#66).
- Releases are created as drafts (#290).
- Pull request guard, malware scan and dependency hardening (#125), with later fixes (#276, #277).
- Rust dependency audit (#279), Markdown lint (#96), documentation link check and other checks (#102), and repository automation (#85).
- WASM size budget and a coverage target (#224), and Rust tests on Linux, macOS and Windows (#283).
- Keeper and React tests run in CI (#289).

### Fixed

- A corrupt keeper state file fails with an error that names the file (#98).
- The keeper's error table matches the contract's error codes (#289).

### Tests

- Lifecycle and allow-list events (#224, #186), every error variant, cancel authorization and unknown ids (#262), and `deactivate_plan` authorization (#264).
- Random sequences of subscribe, charge and cancel (#233), id counters, resubscribing, pausing and timestamps near the maximum (#263), and fuzzed pagination (#269).
- Allowance and balance failures, reads while paused, and plan order (#177), frozen and clawed-back holders, hourly charging and storage keys (#234).
- TTL extension and resource usage (#225), and the cost of long lists (#266).
- `disallow_token` with existing plans (#223), `MIN_PERIOD_SECS` boundaries (#178), pinned `version()` (#183), and subscription lists after resubscribing (#184).
- Pagination edge cases (#100), admin functions (#101) and `is_due` (#107).
- Keeper passes (#95) and state persistence (#98).

### Documentation

- API reference and merchant integration guide (#232), sequence diagrams (#221), testnet walkthrough (#224), FAQ (#63) and error codes table (#93).
- Threat model, decision records, glossary, development and release guides (#65), and an update on duplicate subscriptions (#103).
- Mainnet readiness checklist and keeper runbook (#264).
- Subscriber, wallet and design comparison guides (#280), allowance cookbook (#281), and time and storage explained (#284).
- Local network guide, CLI troubleshooting, changelog and glossary updates (#282).
- Security guidance for merchants and subscribers, a keeper decision record and the monorepo overview (#285).
- Platform setup, first pull request, incident response and admin multisig guides (#286).
- Authorization matrix for every public function (#293).
- Storage layout (#287), upgrade policy, monitoring guide and CLI cheat sheet (#283).
- Testnet deployment records and setup steps (#62, #64), the live demo link (#92), and corrections to match the code (#288).
- Issue templates and guidelines (#111, #123) and changelog formatting (#124).

### Dependencies

- GitHub Actions (#53, #86, #87, #88, #90, #97, #179, #180, #181) and npm development packages (#182).
- `serde_json` 1.0.157 and `soroban-sdk` 29.0.1, which replaces yanked 29.0.0 runtime crates (#294).

## [0.2.0] - 2026-12-08

### Added

- Admin role and emergency controls: two-step admin transfer, pause/unpause, and admin-authorized token allow-list management (`#38`, `#50`).
- Per-plan subscriber caps and active-subscriber counting, plus paginated merchant and subscriber indexes (`#44`, `#45`, `#36`).
- Free-trial support for plans, including trial schedules and existing-subscription behavior (`#43`).
- Permissionless subscription TTL extension with `bump_subscription` (`#37`).
- A TypeScript keeper bot scaffold and event-driven subscription discovery with a durable cursor for restarts and missed events (`#33`, `#59`).
- Docker and scheduled-run guidance for the keeper, plus allowance revocation and contributor workflow guides (`#47`, `#46`, `#55`).
- Contract event schema documentation for indexer authors (`#57`).
- `Property/fuzz tests` for schedule arithmetic, including overflow and 10,000-case coverage; the schedule now returns `ScheduleOverflow` (code 19) before any transfer (`#49`).
- Hostile-token re-entrancy tests proving a subscription is charged at most once per period (`#48`).
- Additional isolation and balance-validation coverage for subscriptions across merchants and subscribers (`#34`, `#35`).

## [0.1.0] - 2026-10-09

### Added

- `subscription-manager` contract: plans, subscriptions, permissionless `charge`, cancellation.
- Unit tests, CI, build/deploy scripts.
- Architecture and roadmap documentation.

[Unreleased]: https://github.com/standing-order-labs/standing-order/compare/v0.3.0...main
[0.3.0]: https://github.com/standing-order-labs/standing-order/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/standing-order-labs/standing-order/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/standing-order-labs/standing-order/releases/tag/v0.1.0
