# Incident response: pausing the contract

This runbook is for a suspected incident affecting plans or recurring charges
on a deployed `subscription-manager` contract. Pausing is a containment action,
not a refund or a rollback. Read the [threat model](THREAT_MODEL.md) and
[API reference](API.md) before using an administrator key.

## When to pause

Pause promptly when one of these signals is credible:

- the deployed contract ID or WASM does not match the approved release;
- a merchant reports unexpected plan ownership or a suspicious
  `PlanTransferred` event;
- an allow-listed token, issuer or network configuration is wrong;
- monitoring shows repeated unexpected charges or a compromised admin key;
- an RPC/indexer view is inconsistent and you cannot establish which actions
  are safe.

Do not pause solely because a keeper is offline. `charge` is permissionless and
subscribers can cancel without the keeper, so first distinguish an availability
problem from an authorization or payment-integrity incident.

## Who can pause

Only the current contract admin can call `pause`; the contract requires that
address's authorization. A keeper, merchant, subscriber and token issuer cannot
pause the contract. On mainnet the admin should be a Stellar multisig; follow
[ADMIN_MULTISIG.md](ADMIN_MULTISIG.md) rather than sharing a single secret key.

## Containment procedure

1. **Capture evidence.** Record the contract ID, network passphrase, current
   ledger, alert/event IDs, affected plan or subscription IDs and the release
   or WASM hash. Do not put secrets or full wallet seeds in the incident log.
2. **Confirm the target.** Read the admin and pause state before signing:

   ```bash
   stellar contract invoke --id <CONTRACT_ID> --network <NETWORK> -- get_admin
   stellar contract invoke --id <CONTRACT_ID> --network <NETWORK> -- is_paused
   ```

   Check that the returned admin is the approved multisig and that the network
   is the intended one. Stop if either check is unexpected.
3. **Pause once.** Submit the admin-authorized call from the approved identity:

   ```bash
   stellar contract invoke \
     --id <CONTRACT_ID> \
     --source-account <ADMIN_IDENTITY> \
     --network <NETWORK> \
     -- pause
   ```

   A second pause is rejected as `AlreadyPaused`; do not retry it blindly.
4. **Verify containment.** Query `is_paused` again and record the transaction
   hash and ledger. Confirm that new `create_plan`, `subscribe`, `charge`,
   `nominate_merchant` and `accept_merchant` attempts are rejected. Do not
   infer this from a UI banner alone.
5. **Communicate.** Tell merchants, subscribers and keeper operators that new
   plan creation, subscriptions and charges are paused, identify the affected
   network/contract, and provide the next update time. Do not promise refunds
   until the ledger evidence has been reconciled.

## What pausing does and does not do

While paused, `create_plan`, `subscribe`, `charge`, `nominate_merchant` and
`accept_merchant` stop. Pausing does **not** move funds, undo a confirmed
payment, change an existing plan, or revoke token allowances. `cancel`,
`cancel_many` and `cancel_merchant_nomination` remain available so subscribers
can stop future charges and merchants can complete a pending transfer
nomination cancellation.

## Investigation and recovery

1. Freeze releases and keeper deployments until the contract ID, WASM hash,
   admin and allow-list are reconciled with the approved deployment record.
2. Query `get_plan`, `get_subscription`, contract events and token allowance
   state for affected IDs. Preserve transaction hashes and ledger numbers.
3. Rotate a compromised admin through the documented two-step admin transfer
   once the replacement multisig is ready. If the key is lost, there is no
   emergency bypass; escalate to the maintainers and follow the migration plan.
4. Correct off-chain configuration and notify affected users. A contract pause
   does not repair an already-recorded payment.
5. After two-person review, resume only when the cause is understood:

   ```bash
   stellar contract invoke \
     --id <CONTRACT_ID> \
     --source-account <ADMIN_IDENTITY> \
     --network <NETWORK> \
     -- unpause
   stellar contract invoke --id <CONTRACT_ID> --network <NETWORK> -- is_paused
   ```

   Record the unpause transaction, reviewer identities, evidence and monitoring
   plan. `unpause` is admin-only and fails if the contract was not paused.

## Recovery checklist

- [ ] Correct contract ID, network passphrase and release hash confirmed.
- [ ] Admin authorization verified by two operators.
- [ ] Affected plans, subscriptions, payments and events exported.
- [ ] Keeper and RPC dashboards show normal behavior or an accepted limitation.
- [ ] Merchants/subscribers received a status update and support path.
- [ ] `is_paused` and the pause/unpause transaction hashes recorded.
- [ ] Post-incident review added to the threat-model risk register.
