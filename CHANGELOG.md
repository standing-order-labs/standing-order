# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Tests for keeper state persistence: a missing file starts fresh, a corrupt file fails with an error naming the path, and save/load round trips (`#70`).
- Tests that each charge consumes exactly the plan amount of allowance, that an allowance for two periods stops the third charge with `PaymentFailed`, and that a failed charge leaves allowance, balances and the schedule unchanged (`#136`).
- A test that a charge fails with `PaymentFailed` when the subscriber has enough allowance but a balance below the plan amount, leaving the subscription and the merchant balance unchanged (`#137`).
- A test that `list_plans` keeps merchants with interleaved plan creation separate, in creation order, and returns an empty list for a merchant with no plans (`#143`).
- A test that the read-only functions keep returning correct data while the contract is paused, and that `is_due` is false for every subscription until unpause (`#134`).

### Changed

- A corrupt keeper state file now fails with an error that names the file and suggests deleting it, instead of a bare JSON parse error (`#70`).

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
