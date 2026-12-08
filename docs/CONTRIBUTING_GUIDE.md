# Start here: contributing to Standing Order

This is the local-workflow companion to the project
[README](../README.md) and the contribution policy in
[CONTRIBUTING.md](../CONTRIBUTING.md). Read both before opening a pull request:
the README explains the contract and repository layout, while CONTRIBUTING.md
defines the rules contributors and reviewers follow.

## Local setup

Standing Order is a Rust/Soroban workspace. Install stable Rust (1.91 or newer),
the Soroban WebAssembly target, and Stellar CLI 25.2 or newer:

```bash
rustup target add wasm32v1-none
cargo install --locked stellar-cli
```

Then clone your fork, add the upstream repository as a remote if needed, and
create a focused branch:

```bash
git clone https://github.com/<your-account>/standing-order.git
cd standing-order
git remote add upstream https://github.com/standing-order-labs/standing-order.git
git checkout -b fix/<short-name>
```

Before opening a pull request, run the same aggregate local check:

```bash
make check
```

It runs formatting, Clippy with warnings denied, and the workspace test suite.

## Finding and claiming work

Issue labels describe both the kind of work and its expected size:

| Label | Meaning |
| --- | --- |
| `help wanted` | Maintainers welcome contributor help on this issue. |
| `difficulty: easy` | Small, well-scoped contribution; a good place to learn the repository. |
| `difficulty: medium` | Requires familiarity with the affected component and its tests. |
| `difficulty: hard` | Cross-cutting, security-sensitive, or design-heavy work that needs prior discussion. |

To avoid duplicate work:

1. Choose one unassigned issue.
2. Comment that you would like to claim it.
3. Wait until a maintainer assigns it before starting.
4. Keep only one active claim at a time.

Do not begin work on an issue already assigned to someone else. If your
availability changes, leave a comment so maintainers can return the issue to
the pool.

## Preparing a pull request

Keep each PR focused on one issue. Add or update tests for behavior changes,
use a Conventional Commit prefix such as `fix:`, `feat:`, `docs:`, or
`test:`, and link the issue in the PR description with `Closes #<n>`.

Reviewers expect contributors to be able to explain every submitted change,
including AI-assisted changes. For contract work, follow the additional
authorization, storage, documentation, and changelog checklist in
[CONTRIBUTING.md](../CONTRIBUTING.md). Small, tested, clearly explained
changes are much easier to review safely.
