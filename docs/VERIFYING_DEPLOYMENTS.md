# Verifying a deployment

Anyone can check that a deployed contract runs the code we published.

## From a GitHub release

Each release tag builds the optimized WASM in CI and attaches it, with its SHA-256, to the release.

```bash
# download subscription_manager.optimized.wasm from the release page, then:
./scripts/verify-deployment.sh <contract-id> subscription_manager.optimized.wasm testnet
```

`OK` means the on-chain code is byte-for-byte the released artifact.

## Deploy the released artifact

To make verification meaningful, deploy the WASM **attached to the release** rather than a local rebuild. Local builds on different machines or toolchains can produce different bytes, which would show up as a mismatch even for identical source.

```bash
stellar contract deploy --wasm subscription_manager.optimized.wasm --source-account deployer --network testnet \
  -- --admin "$(stellar keys address deployer)"
```

Everything after `--` goes to the contract's constructor, which sets the admin. The v0.2.0 release has no constructor and does not take this argument.

## What this does not prove

It proves the deployed code matches a published file. It does not prove the code is safe: the contract is still unaudited. The `v0.2.0` testnet instance was built locally before the release workflow existed, so it has no published artifact to compare against; verification starts with the next release.
