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

## Markdown

The Markdown lint workflow runs on pull requests that change Markdown files. Run
the same check locally from the repository root:

```bash
npx --yes markdownlint-cli2@0.24.2 "**/*.md" "#node_modules" "#target"
```

## Building and deploying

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

Pull requests that touch `apps/keeper/`, the root `package.json` or the lockfile also run the **Keeper CI / docker** job. It builds `apps/keeper/Dockerfile` without pushing it, then checks that the image starts (with no configuration it must stop on `Missing required environment variable`) and runs as the `node` user. To reproduce it locally from the repository root:

```bash
docker build -f apps/keeper/Dockerfile -t standing-order-keeper:ci .
docker run --rm standing-order-keeper:ci --once   # expect: Missing required environment variable CONTRACT_ID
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
