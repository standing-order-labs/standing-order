# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Tests with a hostile token that re-enters `charge` from `transfer_from`, showing a subscription is charged at most once per period; documented under Re-entrancy in `docs/ARCHITECTURE.md`.
- Token allow-list: `allow_token`, `disallow_token` and `is_token_allowed`, managed by the admin. `create_plan` rejects tokens that are not listed with `TokenNotAllowed`. The list starts empty, so a new deployment needs `init_admin` and `allow_token` before the first plan.

## [0.1.0] - 2026-10-09

### Added
- `subscription-manager` contract: plans, subscriptions, permissionless `charge`, cancellation.
- Unit tests, CI, build/deploy scripts.
- Architecture and roadmap documentation.
