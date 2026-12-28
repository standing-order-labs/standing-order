# Development guide

## Prerequisites

- Rust (stable, 1.91 or newer) with the `wasm32v1-none` target: `rustup target add wasm32v1-none`
- [`stellar-cli`](https://developers.stellar.org/docs/tools/cli) 25.2 or newer
- Node.js 20 or newer for the keeper (`apps/keeper`)
- A bash shell (Git Bash on Windows is fine) for the scripts in `scripts/`

## The check every pull request must pass

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

`make check` runs the same commands if `make` is installed. On Windows you can run the three commands directly.

## Platform verification

The commands below are the supported contributor path. They intentionally use
the same workspace commands on every operating system; only the shell used to
copy the environment file and the optional `make` shortcut differs.

| Step | Linux | macOS | Windows (PowerShell or Git Bash) |
| --- | --- | --- | --- |
| Install Rust and target | `rustup target add wasm32v1-none` | Same command | Same command in PowerShell or Git Bash |
| Install Stellar CLI 25.2+ | `cargo install --locked stellar-cli` | Same command | Same command; MSVC toolchain is recommended |
| Install keeper dependencies | `npm install` | Same command | Same command |
| Configure keeper | `cp apps/keeper/.env.example apps/keeper/.env` | Same command | PowerShell: `Copy-Item apps/keeper/.env.example apps/keeper/.env`; Git Bash: use `cp` |
| Run Rust checks | `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` | Same commands | Same commands; run them directly rather than `make check` |
| Run documentation checks | `npm run docs:links` and `npm run test:scripts` | Same commands | Same commands |

The Linux commands are the reference path used by CI. macOS uses the same Rust
and Node workspace tools; install them with `rustup` and the Node version
manager of your choice. On Windows, use the MSVC Rust toolchain and Visual
Studio C++ Build Tools. If `cargo test` reports a missing `dlltool.exe`, switch
from the GNU toolchain to MSVC or run the commands in WSL. Git Bash is suitable
for the repository scripts, but PowerShell is also supported for commands that
do not depend on Bash syntax.

These are development checks, not a claim that a contributor's machine can
reproduce every hosted CI environment. Record the OS, toolchain versions and
the first failing command in a pull request when a platform-specific result
differs.

## Platforms tested in CI

The `test-matrix` job in `.github/workflows/ci.yml` runs `cargo test --workspace`
on Ubuntu and Windows with a separate cache per runner. `fail-fast` is disabled
so a failure on one operating system does not hide a platform-specific failure
on another. Formatting, lint and contract build checks remain in the Linux
`check` job.

The same tests run on macOS in `.github/workflows/rust-macos.yml`. It is a
separate workflow because GitHub sometimes has no macOS runner free and cancels
the job, which would otherwise mark the whole CI run as failed.

If a Windows checkout reports path or linker errors, use a short checkout path
and the MSVC Rust toolchain (the default for `rustup` on Windows). Git Bash is
fine for the shell scripts, but `cargo` and `rustup` must resolve to the same
toolchain from that shell.

## Markdown

The Markdown lint workflow runs on pull requests that change Markdown files. Run
the same check locally from the repository root:

```bash
npx --yes markdownlint-cli2@0.24.2 "**/*.md" "#node_modules" "#target"
```

## Property tests

`contracts/subscription-manager/src/test.rs` has two kinds of property tests (proptest):

- `schedule::prop_next_*` check the pure schedule math. CI runs them with
  `PROPTEST_CASES=10000`.
- `schedule::prop_contract_schedule_is_monotonic` and
  `sequences::prop_random_sequences_keep_invariants` drive the contract in a fresh
  `Env` per case, so they run 32 cases by default. The sequence test generates
  random mixes of `subscribe`, `charge`, `cancel` and time advances for three
  users on two plans. After every step it checks that token supply is conserved,
  no balance is negative, `next_charge` and charge counts never decrease, and a
  failed call leaves subscriptions, balances and counters unchanged.

To run more cases locally:

```bash
PROPTEST_CASES=1000 cargo test -p subscription-manager prop_random_sequences
```

On a failure proptest prints the shrunk operation sequence, which reproduces it.

## Building and deploying

For a disposable standalone chain, see [`LOCAL_NETWORK.md`](LOCAL_NETWORK.md).
It covers Docker quickstart, local funding, constructor initialization, native
XLM allow-list setup, resets and Windows WSL/Git Bash notes. The commands below
target a configured network such as Testnet:

```bash
./scripts/build.sh subscription-manager
./scripts/deploy.sh subscription-manager testnet deployer
```

After every deployment, initialize the contract immediately (see `docs/deployments/testnet.md`).

## Keeper

```bash
npm install
cp apps/keeper/.env.example apps/keeper/.env   # then fill in the values
```

See `apps/keeper/README.md` for running it. Never commit `.env`.

Lint and format the keeper from the repository root, or with `-w apps/keeper`:

```bash
npm run lint
npm run format:check
```

## Where things live

| Path | What it holds |
| ---- | ------------- |
| `contracts/subscription-manager/src/lib.rs` | Public contract functions |
| `contracts/subscription-manager/src/storage.rs` | Storage keys and TTL handling |
| `contracts/subscription-manager/src/test.rs` | Unit and property tests |
| `apps/keeper/` | TypeScript keeper bot |
| `docs/` | Architecture, threat model, decisions, guides |

## Troubleshooting

- **`error calling dlltool 'dlltool.exe': program not found` when running `cargo test` on Windows.** You are on the GNU toolchain without MinGW. Either switch to the MSVC toolchain (`rustup default stable-x86_64-pc-windows-msvc`, which needs the Visual Studio C++ Build Tools), install MSYS2 and put its `mingw64\bin` on your PATH, or run the tests in WSL. GitHub's CI runs the tests on Linux regardless.
- **`make: command not found` on Windows.** Run the underlying `cargo` commands directly.
- **Soroban SDK type errors after updating dependencies.** Run `cargo update -p soroban-sdk` and check the SDK's release notes; major SDK bumps can change the contract ABI.

## Documentation checks

Run `npm run docs:links` to verify that relative links in Markdown files resolve, and `npm run test:scripts` to run the checker tests. CI runs both on pull requests that change Markdown.
