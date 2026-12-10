# Testnet deployments

Network: Stellar Testnet (`Test SDF Network ; September 2015`)

| Contract               | Version | Contract ID | WASM hash | Date |
| ---------------------- | ------- | ----------- | --------- | ---- |
| `subscription-manager` | 0.1.0   | CC35ZGUDYXYVX3JLP4WK5SS4WTTY45ZLI6V53YY7DFOTJACCK5BTN56D | 4d252cfa017a11bb4f24807b887fa4671ce0bc5a88b3a716df8f25e29cc6ce59 | 2026-10-09 |
| subscription-manager | 0.2.0 | CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 | 9eb2542d5ac6d0e42b96f4a2e26aef8d6f4bb3296fd816f0135a1d9c76fa744e | 2026-12-09 |

## Required Setup After Deployment

> **Warning:** `init_admin` can be called only once and MUST be run immediately after deployment. If you fail to initialize the admin, anyone else can claim admin.

Initialize the admin with the deployer's address:

```sh
stellar contract invoke --id <CONTRACT_ID> --source-account <DEPLOYER_IDENTITY> --network testnet -- init_admin --admin <DEPLOYER_ADDRESS>
```

If the command returns `AdminAlreadyInitialized`, setup was already completed; do not retry it.

Allow a payment token:

```sh
stellar contract invoke --id <CONTRACT_ID> --source-account <DEPLOYER_IDENTITY> --network testnet -- allow_token --token <TOKEN_CONTRACT_ID>
```

To obtain the native XLM Stellar Asset Contract (SAC) ID, run:

```sh
stellar contract id asset --asset native --network testnet
```

Verify the configured admin with:

```sh
stellar contract invoke --id <CONTRACT_ID> --source-account <DEPLOYER_IDENTITY> --network testnet -- get_admin
```

### Current v0.2.0 testnet instance

- Contract ID: `CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4`
- Admin: `GBB72MTO6CUS4UWMCHSTK5XBCOL5GJED6PEXRXS3JSA3JLXUWMUUXM3F`
- Allowed token: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` (native XLM SAC)
- Initialized on: 2026-12-10

## Recording a new deployment

1. Build and optimize: `./scripts/build.sh subscription-manager`
2. Deploy: `./scripts/deploy.sh subscription-manager testnet <account>`
3. Add a new row above with the printed contract ID, the WASM hash and the date.

## One-command setup

Instead of running the commands above by hand, run `./scripts/testnet-setup.sh <contract-id> <source-account>`. It refuses to run if an admin is already set, initializes the admin, allow-lists the native XLM asset contract (or a token passed as the third argument) and verifies the result.
