# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Tests with a hostile token that re-enters `charge` from `transfer_from`, showing a subscription is charged at most once per period; documented under Re-entrancy in `docs/ARCHITECTURE.md`.

## [0.1.0] - 2026-10-09

### Added
- `subscription-manager` contract: plans, subscriptions, permissionless `charge`, cancellation.
- Unit tests, CI, build/deploy scripts.
- Architecture and roadmap documentation.
