# Threat model

For the operational procedure when an incident requires containment, see
[INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).

**Status:** v0.2.x, testnet only, **not audited**. This document states what the contract protects, what it assumes, and what is still open. If the code and this file disagree, the code is right and this file has a bug: please open an issue.

## Assets

- **Subscriber funds.** They stay in the subscriber's own account. The contract never holds a token balance.
- **Merchant revenue.** The expected payment for each period, paid directly to the merchant.
- **Contract state.** Plans (including who each plan pays), pending plan transfers, subscriptions, the admin address, the pause flag and the token allow-list.

## Actors and trust

| Actor      | Trusted to                                                          | Not trusted to                                   |
| ---------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| Merchant   | Create plans that describe what they sell, and hand a plan to a new merchant with that merchant's agreement | Charge more, or more often, than the plan allows |
| Subscriber | Sign for their own subscribe and cancel calls (including `cancel_many`) | Nothing else is assumed                      |
| Keeper     | Nothing. `charge` is permissionless and a keeper holds no privilege | Choose destination, amount or timing             |
| Admin      | Pause the contract and choose which tokens plans may use            | Move subscriber funds or edit plans and subscriptions |
| Token      | Behave like a SEP-41 token (for tokens on the allow-list)           | Anything, if it is not on the allow-list         |

## Admin powers

The admin surface is deliberately small: the constructor (sets the admin at deployment), `nominate_admin` and `accept_admin` (two-step transfer), `pause` and `unpause`, `allow_token` and `disallow_token`.

- `pause` blocks `create_plan`, `subscribe`, `charge`, `nominate_merchant` and `accept_merchant`. `cancel`, `cancel_many` and `cancel_merchant_nomination` are never paused, so subscribers can always stop future charges and merchants can always withdraw a pending transfer.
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
| 6 | Admin initialization front-running | The admin is set in the contract's constructor, atomically at deployment (`scripts/deploy.sh`). There is no separate transaction after deployment and so no window where anyone else can claim the role | Mitigated |
| 7 | Admin key compromise | Impact is limited to pausing and changing the token allow-list. Use a multisig admin on mainnet | Accepted for testnet |
| 8 | Storage expiry (TTL) | Entries extend their TTL on use; `bump_subscription` is permissionless. Verified by `bump_subscription_keeps_entries_readable_past_their_original_ttl_window`, `entry_never_bumped_or_used_becomes_unreadable_after_ttl_expiry`, `charge_extends_subscription_and_plan_ttl` and `cancel_extends_subscription_ttl_but_not_plan_ttl` in `test.rs` | Mitigated, tested |
| 9 | Arithmetic overflow in schedule math | Checked arithmetic, release profile with `overflow-checks = true`, property tests, and plan periods capped at `MAX_PERIOD_SECS` (ten years) | Mitigated, tested |
| 10 | Keeper griefing or spam | A failed `charge` reverts cleanly; keepers have no privileges | Mitigated |
| 11 | Timestamp manipulation | Uses the ledger timestamp; the minimum period is one hour | Accepted |
| 12 | Plan pushed to the wrong account (typo, or an address nobody controls) | Plan transfer is two-step: the nominee must sign `accept_merchant`. A pending nomination can be replaced or withdrawn by the merchant ([ADR 0009](adr/0009-two-step-plan-transfer.md)) | Mitigated, tested |
| 13 | Stolen merchant key redirects future revenue through a plan transfer | New since plan transfers: the holder of a merchant key can nominate and accept an account they control. Subscriber exposure does not grow (terms and allowance are unchanged), every step emits an event merchants can alert on, and the pause blocks nominating and accepting during an incident. Merchants should use a multisig or similarly protected key | **Accepted**, documented in ADR 0009 |
| 14 | Subscribers pay a merchant they did not choose | A transfer cannot change token, amount or period; `get_plan` and `PlanTransferred` show the current payee; `cancel` and `cancel_many` always work, including while paused. Wallets should surface transfers to subscribers | Documented, client side |
| 15 | Outsider transfers or blocks someone else's plan | Only the plan's merchant can nominate or withdraw; only the nominee can accept; every call is checked by host authorization | Mitigated, tested |
| 16 | Partial batch cancel leaves a subscriber half-cancelled | `cancel_many` checks every id (owner, status, duplicates) before writing anything and is bounded to 25 ids | Mitigated, tested |
| 17 | Issuer freezes a holder of a Stellar asset (revokes authorization) | `charge` uses `try_transfer_from`; a deauthorized subscriber or merchant makes it return `PaymentFailed` with balances, allowance, schedule and counters unchanged, so the subscription stays due. Restoring authorization lets the next `charge` succeed on the same schedule | Mitigated, tested |
| 18 | Issuer claws back a subscriber's balance between periods | The next `charge` fails with `PaymentFailed` and leaves the schedule intact: same `next_charge`, same charge count, allowance not consumed. A top-up lets charging resume. Merchants see the failure only as a missed payment, so keepers should alert on repeated `PaymentFailed` | Mitigated, tested |

## Known limitations

- The contract has not been audited and must not hold real funds.
- Behavior for existing plans and subscriptions after `disallow_token` is verified by tests (`#114`) and documented in `docs/ARCHITECTURE.md` under [Token allow-list](ARCHITECTURE.md#token-allow-list): it blocks `create_plan` only. Notably, `subscribe` does not check the allow-list either, so new subscribers can still join an existing plan after its token is disallowed, not just subscribers who joined before.
- Duplicate active subscriptions to the same plan are rejected (fixed in #54 after v0.2.0); the behavior is covered by tests.
- Plan transfers take effect as soon as the nominee accepts; there is no time lock between acceptance and the first payment to the new merchant (item 13, ADR 0009).
- A plan's metadata hash (`#113`) is purely advisory: it proves the merchant committed to a specific terms document at the time they called `set_plan_metadata_hash`, assuming the merchant's key was not compromised at that time. It does not verify that any particular off-chain document actually hashes to that value, does not stop a merchant from publishing different terms afterward (the merchant can always call it again to replace the hash), and does not stop a merchant from simply never setting one.
- The keeper's optional, signed outcome log (`#110`, `apps/keeper/README.md`) is evidence about what one keeper process observed and signed, not a chain-verified record: a signature proves only that whoever held `KEEPER_SECRET` produced that exact line at some point. It does not prove the chain state the keeper claims to have seen was accurate at the time, does not stop the keeper's operator from editing their own log before sharing it (append-only is a convention this tooling follows, not something enforced against the operator) or from simply not running it, and provides no protection if `KEEPER_SECRET` itself is compromised, since the same key both authorizes charges and signs these records. It is out of scope for this contract's own threat model in the same way the rest of keeper deployment security is (see "Out of scope" below); it exists to help a merchant and a subscriber compare notes after a dispute, not as an on-chain guarantee.

## Out of scope

Token contracts themselves, wallets and frontends, keeper deployment security, and Stellar network consensus.

## Reporting

See [SECURITY.md](../SECURITY.md).
