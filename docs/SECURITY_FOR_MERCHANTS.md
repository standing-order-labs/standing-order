# Security considerations for merchants

Merchants control the receiving account and publish the plans that subscribers
choose. A mistake in either place can direct future payments to the wrong
account or expose subscribers to a plan they did not intend to accept. This
guide is complementary to the [threat model](THREAT_MODEL.md), which describes
the contract's guarantees and assumptions for all actors.

## Protect the receiving account

The `merchant` address in a plan receives every successful payment. Protect the
signing key as a payment-receiving account, not as a disposable deployment
identity. Use a hardware-backed or multisig account where possible, keep
secrets out of CI logs and shell history, and verify the address shown by the
wallet before signing `create_plan` or a plan ownership transfer.

Plan ownership transfer is two-step: the current merchant nominates an address
and the nominee must sign `accept_merchant`. A compromised merchant key can
still redirect future revenue by nominating an account it controls (threat
model item 13), so alert on `MerchantNominated` and `PlanTransferred` events.

## Choose and verify the token

The contract admin's allow-list limits which token contracts new plans may
name, but allow-listing is not a guarantee that a token is economically safe.
Before publishing a plan:

- confirm the token contract ID and network from an authoritative token-list or
  issuer source;
- check the token's decimals and express `amount` in its smallest units;
- understand issuer authorization, freezes and clawbacks; a deauthorized
  account can make a later `charge` fail;
- never substitute a similarly named token or a contract from another network.

`disallow_token` prevents new plans but does not rewrite existing plans or
subscriptions. Existing subscriptions should be monitored and deactivated
deliberately if the token is no longer acceptable.

## Verify the contract and plan before publishing

Pin the network passphrase and the deployed `subscription-manager` contract ID
in configuration. Do not trust an ID copied from an unverified chat or UI.
Inspect the deployed interface and version, then read back `get_plan` after
creation. Compare merchant, token, amount, period, trial and subscriber cap
with the intended terms. Publish those terms to subscribers before asking for
an allowance.

The contract has no in-place upgrade path. A new contract deployment is a new
trust decision; follow the deployment verification guide and update the
contract ID everywhere rather than silently replacing a value.

## Pause and monitor

The admin can pause `create_plan`, `subscribe`, `charge`, and plan transfers;
`cancel` and cancellation of a pending transfer remain available. Treat a
pause as an incident signal, not a routine billing control. Investigate the
reason, communicate with subscribers, and verify `is_paused` before resuming.

Monitor `Subscribed`, `Charged`, `Cancelled`, `PlanDeactivated`,
`MerchantNominated`, `PlanTransferred`, `TokenAllowed` and `TokenDisallowed`
events. A due subscription with repeated `PaymentFailed` results needs
attention to token authorization, allowance and subscriber balance. Keep the
keeper's event cursor and outcome log, but remember the keeper is permissionless
and its log is not an on-chain guarantee.

## Merchant checklist

- [ ] The contract ID and network passphrase came from a verified deployment.
- [ ] The receiving merchant address was checked in the signing wallet.
- [ ] The token contract, issuer, decimals and smallest-unit amount were verified.
- [ ] Period, trial, cap and plan metadata match the terms shown to subscribers.
- [ ] Monitoring alerts on charge failures, pauses and plan transfer events are active.
- [ ] Admin keys are protected by a multisig or equivalent operational control.
- [ ] A new contract deployment follows the documented migration policy; no one
      assumes the old contract can be upgraded in place.
