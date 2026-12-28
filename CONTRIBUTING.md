# Contributing to Standing Order

Thanks for helping! This project handles money-adjacent logic, so we favor small, well-tested, well-explained changes.

## Ground rules

- **Pick an issue first.** Comment to be assigned before you start; do not work on issues assigned to someone else.
- **Keep scope tight.** One issue, one PR. Do not bundle refactors or unrelated fixes.
- **Understand what you submit.** AI-assisted code is fine only if you have read, run and can explain every line. Low-quality, untested or unexplained submissions will be closed.
- **No drive-by trivia.** Pure typo or whitespace PRs made to collect credit will not be merged.

## Setup

```bash
rustup target add wasm32v1-none
cargo install --locked stellar-cli   # 25.2+
cargo test --workspace
```

## Workflow

New to GitHub forks and pull requests? Follow the [first pull request walkthrough](docs/FIRST_PULL_REQUEST.md) before starting.

1. Fork the repo and create a branch: `feat/<short-name>` or `fix/<short-name>`.
2. Make your change with tests.
3. Run the full check locally:

   ```bash
   cargo fmt --all
   cargo clippy --workspace --all-targets -- -D warnings
   cargo test --workspace
   ```

4. Commit using [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
5. Open a PR using the template and link the issue with `Closes #<n>`.

## Contract change checklist

- Every new public function has tests for the success path and each error path.
- Every state-changing function calls `require_auth()` for the right party, or documents why it is permissionless.
- New storage keys are documented in `docs/ARCHITECTURE.md`.
- User-visible changes are recorded in `CHANGELOG.md`.

## WASM size budget

CI builds and optimizes `subscription-manager`'s WASM (`stellar contract build` then `stellar contract optimize`, the same steps as `scripts/build.sh`) and fails the pull-request job if the optimized artifact exceeds **35840 bytes (35 KiB)**.

That budget is the real measured size at the time it was set (29943 bytes) plus about 20% headroom, so a typical small feature doesn't need the budget raised, but sustained growth is caught before it reaches a release. If your change legitimately needs more room, raise `WASM_SIZE_BUDGET_BYTES` in `.github/workflows/ci.yml` in the same PR and say why in the PR description, rather than leaving it to grow silently.

To check the size locally before pushing:

```bash
./scripts/build.sh subscription-manager
stat -c%s target/wasm32v1-none/release/subscription_manager.optimized.wasm
```

## Coverage

`make coverage` runs [`cargo-llvm-cov`](https://github.com/taiki-e/cargo-llvm-cov) over the whole workspace and writes an lcov report to `target/llvm-cov/lcov.info`.

Install the tool once:

```bash
cargo install cargo-llvm-cov --locked
```

Then:

```bash
make coverage
```

To view the report locally instead of just feeding it to other tooling (an editor's lcov extension, a CI coverage-upload step, etc.), generate an HTML report instead and open it directly:

```bash
cargo llvm-cov --workspace --html
open target/llvm-cov/html/index.html   # or `xdg-open` on Linux
```

## Reviews

Maintainers aim to give a first response within 5 business days. Be kind in review; see the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing you agree that your contributions are licensed under the Apache License 2.0.
