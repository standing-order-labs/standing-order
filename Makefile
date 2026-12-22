.PHONY: build test fmt lint check coverage clean

build:
	./scripts/build.sh

test:
	cargo test --workspace

fmt:
	cargo fmt --all

lint:
	cargo clippy --workspace --all-targets -- -D warnings

check: fmt lint test

# Requires `cargo install cargo-llvm-cov`. Writes an lcov report to
# target/llvm-cov/lcov.info; see CONTRIBUTING.md for how to view it.
coverage:
	cargo llvm-cov --workspace --lcov --output-path target/llvm-cov/lcov.info

clean:
	cargo clean
