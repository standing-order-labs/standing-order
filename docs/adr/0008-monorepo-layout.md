# ADR 0008: Monorepo layout

**Status:** Accepted

## Context

The project spans a Rust contract, a TypeScript keeper, and a planned TypeScript SDK and demo app. Separate repositories would split issues, CI and history.

## Decision

Keep everything in one repository: `contracts/` for Soroban code, `apps/` for runnable programs (the keeper today), and `packages/` for libraries (the SDK later), with npm workspaces for the TypeScript side.

## Consequences

- One issue tracker and one set of contribution rules for Rust, TypeScript and docs.
- CI uses path filters so a keeper change does not rebuild the contract and vice versa.
- Contract interface changes and the SDK that depends on them can land in the same pull request.
