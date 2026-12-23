# Admin account as a Stellar multisig

The subscription-manager admin can pause the contract, transfer the admin role
and change the token allow-list. It cannot move contract funds, but a stolen
admin can still stop new charges or authorize an unsafe token. Use a Stellar
account with a signing threshold on mainnet instead of a single secret key.

This guide uses a 2-of-3 account: three independent signers are registered,
the master key is disabled, and medium/high operations require two signatures.
Choose the threshold and signer count for the organization; do not copy the
sample identities into a real deployment.

## Design the signer set

Before creating the account, write down the signers, recovery contacts, network,
threshold and key-rotation procedure. Keep the secret keys in separate hardware
or custodial environments. The contract sees only the multisig account address;
it does not know which signers approved a transaction.

Do not put secret keys in this repository, shell history, CI logs or a shared
chat. Use the testnet network while rehearsing:

```bash
stellar keys generate admin-a --network testnet --fund
stellar keys generate admin-b --network testnet --fund
stellar keys generate admin-c --network testnet --fund
stellar keys address admin-a
stellar keys address admin-b
stellar keys address admin-c
```

The generated addresses are the signer public keys. Keep each secret under the
control of a different operator. Fund only the account that will pay the
transaction fees; signer accounts do not need to be the contract admin.

## Configure the multisig account

Create or select a funded account to become the admin, then add the three
signers with `set-options`. The exact `stellar tx add set-options` flag spelling
can vary between CLI releases, so check `stellar tx add set-options --help`
before signing. The intent is:

```text
signer admin-a: weight 1
signer admin-b: weight 1
signer admin-c: weight 1
master key:     weight 0
low threshold:  2
medium:         2
high:           2
```

For a CLI that supports the following form, build the transaction from the
account that will pay the fee, add all signers and submit only after two
operators have reviewed the summary:

```bash
stellar tx new --source-account admin-account --network testnet \
  --set-options \
  --signer "$(stellar keys address admin-a),1" \
  --signer "$(stellar keys address admin-b),1" \
  --signer "$(stellar keys address admin-c),1" \
  --master-weight 0 --low-threshold 2 --med-threshold 2 --high-threshold 2
```

If your installed CLI exposes `set-options` through `stellar tx add`, use the
equivalent `tx new` + `tx add set-options` flow. Inspect the unsigned XDR before
signing and confirm the destination account, network passphrase, sequence,
signers and thresholds. The account's final public address does not change
when signers are added.

## Deploy with the multisig admin

Pass the multisig account address as the constructor admin. The deployer that
pays the deployment fee may be a separate identity:

```bash
ADMIN_ADDRESS=<MULTISIG_G...>
stellar contract deploy \
  --wasm target/wasm32v1-none/release/subscription_manager.optimized.wasm \
  --source-account deployer \
  --network testnet \
  -- --admin "$ADMIN_ADDRESS"
```

Verify the constructor-set value immediately:

```bash
stellar contract invoke --id <CONTRACT_ID> --network testnet -- get_admin
```

The returned address must equal the multisig address. Record it in the network
deployment document before making any allow-list or pause changes.

## Sign an admin operation

Every admin contract call is a transaction from the multisig account. For
example, to allow a token, prepare the call and review it before collecting two
signatures:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source-account admin-account \
  --network testnet \
  -- allow_token --token <TOKEN_CONTRACT_ID>
```

For offline or hardware-wallet workflows, use the CLI's transaction/XDR mode:

1. Build an unsigned transaction with source `<MULTISIG_G...>` and the
   contract invocation.
2. Save the unsigned XDR in a restricted file and verify the network,
   contract ID, method, arguments, fee and sequence on an independent machine.
3. Each signer signs that exact XDR with their own secret or hardware wallet.
4. Combine the signatures and submit only after the combined weight is at least
   the configured threshold.
5. Query the contract and archive the transaction hash, ledger and reviewer
   names.

The same process applies to `pause`, `unpause`, `disallow_token`,
`nominate_admin` and `accept_admin`. `accept_admin` must be authorized by the
nominated address, so an admin rotation requires the new account's signing
policy as well as the current admin's approval.

## Emergency pause

Use [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) for the evidence, communication
and recovery checklist. A pause still needs the multisig threshold. It blocks
new plans, subscriptions, charges and merchant nominations, but `cancel` and
`cancel_many` remain available to subscribers.

## Key loss and recovery

- Keep an offline record of the signer public keys, threshold and account
  address. Public information is needed to recover the policy; never record
  private keys beside it.
- Maintain at least the threshold number of independent recovery paths. A 2-of-3
  account can survive one unavailable signer, not two.
- Rotate a suspected signer by submitting a new `set-options` transaction that
  removes or replaces the signer, again using the current threshold.
- If fewer than the threshold number of signers remain, the account cannot
  authorize a transaction. There is no contract-level bypass; treat the account
  as unrecoverable and follow the deployment migration plan.

## Two-person checklist

- [ ] Network and contract ID are written in the change request.
- [ ] Admin address equals the intended multisig address.
- [ ] Method and arguments match the approved request.
- [ ] Transaction fee, sequence and validity window were reviewed.
- [ ] Two independent signers approved the same unsigned XDR.
- [ ] Result was queried on-chain and the hash/ledger was recorded.
- [ ] No secret key, seed or signing material was copied into logs or the PR.
