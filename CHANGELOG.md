# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Breaking

- The admin is now set by the contract's constructor, atomically at deployment, instead of a separate `init_admin` call. `init_admin` no longer exists; deployment tooling must pass `-- --admin <ADDRESS>` to `stellar contract deploy` (see `scripts/deploy.sh`). Error code 10 (`AdminAlreadyInitialized`) is retired and not reused. Closes the admin front-running window described in `docs/THREAT_MODEL.md` item 6 (`#112`).

### Added

- Tests that `TokenAllowed` and `TokenDisallowed` include their token address and failed allow-list changes emit no event (`#135`).
- `get_subscription_status(sub_id)` reports whether a subscription is active, due, cancelled or paused without changing its stored status (`#146`).
- `set_plan_metadata_hash(plan_id, hash)` and `get_plan_metadata_hash(plan_id)` let a merchant anchor and a subscriber verify a 32-byte hash of a plan's off-chain terms document. Stored separately from `Plan`, merchant-only, allowed while paused, and emits `PlanMetadataHashSet`. Has no effect on `create_plan`, `subscribe` or `charge` (`#113`).
- A keeper outcome log: with `OUTCOME_LOG_PATH` set, every failed `is_due` check or failed `charge` appends one append-only JSON line recording what the keeper saw. With `OUTCOME_LOG_SIGN=true`, each line is also signed with the keeper's existing key for offline verification. Disabled (no file written) unless `OUTCOME_LOG_PATH` is set (`#110`).
- Tests pinning down `disallow_token`'s effect on existing plans and subscriptions: it blocks `create_plan` only, not `subscribe` (including new subscribers joining after the token was disallowed), `charge`, or `cancel` (`#114`).
- `cancel_many(subscriber, sub_ids)` cancels up to `MAX_CANCEL_MANY` (25) of one subscriber's subscriptions in one transaction, all or nothing. It works while paused and emits a normal `Cancelled` event per subscription. New error `SubscriberMismatch` (22) (`#147`).
- Two-step transfer of plan ownership: `nominate_merchant`, `cancel_merchant_nomination`, `accept_merchant` and `get_pending_merchant`, with `MerchantNominated`, `MerchantNominationCancelled` and `PlanTransferred` events and errors `NoPendingMerchant` (23) and `NomineeIsMerchant` (24). Existing subscriptions keep their terms and later charges pay the new merchant. Design in ADR 0009 (`#148`).
- Tests and documentation for `active_subscriber_count`: it counts only active subscriptions, falls on every cancel, and reuses the subscriber-cap counter (`#150`).
- Tests for keeper state persistence: a missing file starts fresh, a corrupt file fails with an error naming the path, and save/load round trips (`#70`).
- Tests that each charge consumes exactly the plan amount of allowance, that an allowance for two periods stops the third charge with `PaymentFailed`, and that a failed charge leaves allowance, balances and the schedule unchanged (`#136`).
- A test that a charge fails with `PaymentFailed` when the subscriber has enough allowance but a balance below the plan amount, leaving the subscription and the merchant balance unchanged (`#137`).
- A test that `list_plans` keeps merchants with interleaved plan creation separate, in creation order, and returns an empty list for a merchant with no plans (`#143`).
- A test that `list_subscriptions` retains cancelled ids in creation order after resubscription, with pagination independent of page size (`#142`).
- A test that the read-only functions keep returning correct data while the contract is paused, and that `is_due` is false for every subscription until unpause (`#134`).
- Web: `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_NETWORK_PASSPHRASE` in `apps/web/lib/config.ts`, with testnet defaults. An RPC URL that is not an absolute `http`/`https` URL, or that contains credentials, fails the build with an error naming the variable. Documented in `apps/web/.env.example` and the web README, with unit tests run by `npm test -w apps/web` (`#197`).

### Changed

- `subscribe` and `subscribe_with_approval` reject a plan's current merchant with `SelfSubscription` (`26`), recorded in ADR 0010 (`#151`).
- `create_plan` rejects periods longer than `MAX_PERIOD_SECS` (ten 365-day years, 315,360,000 seconds) with `InvalidPeriod`. Existing plans are not affected (`#149`).
- A corrupt keeper state file now fails with an error that names the file and suggests deleting it, instead of a bare JSON parse error (`#70`).

### Documentation and maintenance

- Added the localized web error and custom 404 pages, the RPC/network configuration
  notes, and the current SDK and keeper integration guidance ([#198](https://github.com/standing-order-labs/standing-order/pull/198),
  [#197](https://github.com/standing-order-labs/standing-order/pull/197),
  [#271](https://github.com/standing-order-labs/standing-order/pull/271),
  [#275](https://github.com/standing-order-labs/standing-order/pull/275),
  [#278](https://github.com/standing-order-labs/standing-order/pull/278),
  [#279](https://github.com/standing-order-labs/standing-order/pull/279)).
- Added keeper operational improvements: retries, network checks, health and
  metrics endpoints, dry-run simulation, state versioning and atomic writes,
  graceful shutdown, failure webhooks and startup summaries (`#154`–`#181`,
  grouped by feature; dependency-only updates are intentionally grouped).
- Added contract/API regression coverage for error variants, pagination,
  counters, paused reads, token behavior, schedule invariants and resource
  measurements (`#127`–`#138`, `#142`–`#151`, grouped by theme).
- CI and dependency maintenance pull requests are grouped here rather than
  repeated as individual entries; behavior-changing work is listed above.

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

[Unreleased]: https://github.com/standing-order-labs/standing-order/compare/v0.2.0...main
[0.2.0]: https://github.com/standing-order-labs/standing-order/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/standing-order-labs/standing-order/releases/tag/v0.1.0
