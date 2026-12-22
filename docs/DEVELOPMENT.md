# Development

## Toolchains and platforms

The Rust workspace uses the stable toolchain and the `wasm32v1-none` target.
Install it before building or testing:

```bash
rustup toolchain install stable
rustup target add wasm32v1-none
```

On Linux and macOS the commands above work in a POSIX shell. On Windows, use
PowerShell or Git Bash with `rustup` on `PATH`; the same target name is used:

```powershell
rustup toolchain install stable
rustup target add wasm32v1-none
cargo test --workspace
```

The CI workflow runs the Rust test suite independently on Ubuntu, macOS and
Windows with a separate cache per runner. `fail-fast` is disabled so a failure
on one operating system does not hide a platform-specific failure on another.
The contract build and formatting/lint checks remain in the Linux `check` job.

If a Windows checkout reports path or linker errors, use a short checkout path
and the MSVC Rust toolchain (the default for `rustup` on Windows). Git Bash is
fine for the shell scripts, but `cargo` and `rustup` must resolve to the same
toolchain from that shell. No Unix-only shell command is required by the Rust
test job itself.

## Local checks

```bash
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
./scripts/build.sh subscription-manager
```

The testnet deployment instructions are in
[`deployments/testnet.md`](deployments/testnet.md).
