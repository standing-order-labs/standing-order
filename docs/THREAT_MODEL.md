# Threat model

**Status:** v0.2.x, testnet only, **not audited**. This document states what the contract protects, what it assumes, and what is still open. If the code and this file disagree, the code is right and this file has a bug: please open an issue.

## Assets

- **Subscriber funds.** They stay in the subscriber's own account. The contract never holds a token balance.
- **Merchant revenue.** The expected payment for each period, paid directly to the merchant.
- **Contract state.** Plans, subscriptions, the admin address, the pause flag and the token allow-list.

## Actors and trust

| Actor      | Trusted to                                                          | Not trusted to                                   |
| ---------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| Merchant   | Create plans that describe what they sell                           | Charge more, or more often, than the plan allows |
| Subscriber | Sign for their own subscribe and cancel calls (including `cancel_many`) | Nothing else is assumed                      |
| Keeper     | Nothing. `charge` is permissionless and a keeper holds no privilege | Choose destination, amount or timing             |
| Admin      | Pause the contract and choose which tokens plans may use            | Move subscriber funds or edit plans and subscriptions |
| Token      | Behave like a SEP-41 token (for tokens on the allow-list)           | Anything, if it is not on the allow-list         |

## Admin powers

The admin surface is deliberately small: `init_admin`, `nominate_admin` and `accept_admin` (two-step transfer), `pause` and `unpause`, `allow_token` and `disallow_token`.

- `pause` blocks `create_plan`, `subscribe` and `charge`. `cancel` is never paused, so subscribers can always stop future charges.
- `allow_token` and `disallow_token` change which tokens **new** plans may use.
- No admin function moves funds or modifies an existing plan or subscription.

## Threats and mitigations

| # | Threat | Mitigation | Status |
| - | ------ | ---------- | ------ |
| 1 | Merchant charges more than agreed | Amount and period are fixed in the plan; one charge per period; total exposure is bounded by the subscriber's token allowance | Mitigated, tested |
| 2 | Early or repeated `charge` calls | `NotDue` check and schedule advance on each successful charge | Mitigated, tested |
| 3 | Allowance outlives a cancellation | `cancel` stops charges here, but the allowance lives on the token. Clients should revoke it (see [ALLOWANCE_REVOCATION.md](ALLOWANCE_REVOCATION.md)) | Documented, client side |
| 4 | Malicious or buggy token | Plans can only use allow-listed tokens (default deny) | Mitigated for allow-listed tokens |
| 5 | Re-entrancy through token callbacks | A hostile-token test re-enters `charge` and checks state stays consistent | Tested |
| 6 | Admin initialization front-running | `init_admin` is a separate call after deployment, so the first caller becomes admin. Call it in the same step as the deployment | **Open**: a constructor-based setup is planned |
| 7 | Admin key compromise | Impact is limited to pausing and changing the token allow-list. Use a multisig admin on mainnet | Accepted for testnet |
| 8 | Storage expiry (TTL) | Entries extend their TTL on use; `bump_subscription` is permissionless | Mitigated |
| 9 | Arithmetic overflow in schedule math | Checked arithmetic, release profile with `overflow-checks = true`, property tests, and plan periods capped at `MAX_PERIOD_SECS` (ten years) | Mitigated, tested |
| 10 | Keeper griefing or spam | A failed `charge` reverts cleanly; keepers have no privileges | Mitigated |
| 11 | Timestamp manipulation | Uses the ledger timestamp; the minimum period is one hour | Accepted |
| 16 | Partial batch cancel leaves a subscriber half-cancelled | `cancel_many` checks every id (owner, status, duplicates) before writing anything and is bounded to 25 ids | Mitigated, tested |

## Known limitations

- The contract has not been audited and must not hold real funds.
- Initialization front-running (item 6) is open.
- Behavior for existing plans after `disallow_token` is described in the contract documentation; reviewers should check it against the code.
- Duplicate active subscriptions to the same plan are rejected (fixed in #54 after v0.2.0); the behavior is covered by tests.

## Out of scope

Token contracts themselves, wallets and frontends, keeper deployment security, and Stellar network consensus.

## Reporting

See [SECURITY.md](../SECURITY.md).
