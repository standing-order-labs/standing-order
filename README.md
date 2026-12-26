<!-- markdownlint-disable MD033 MD041 -->
<p align="center">
  <img src="docs/assets/banner.svg" width="100%" alt="Standing Order: pull-based recurring payments for Stellar. Four calendar payments in a row, three paid, and a line marked allowance that stops the fourth.">
</p>

<p align="center">
  <a href="https://github.com/standing-order-labs/standing-order/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/standing-order-labs/standing-order/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI" height="20" alt="CI"></a>
  <a href="https://github.com/standing-order-labs/standing-order/releases/latest"><img src="https://img.shields.io/github/v/release/standing-order-labs/standing-order?style=for-the-badge&amp;color=0969da" height="20" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-57606a?style=for-the-badge" height="20" alt="License: Apache-2.0"></a>
  <a href="docs/MAINNET_READINESS.md"><img src="https://img.shields.io/badge/status-pre--audit%20%C2%B7%20testnet-d4541b?style=for-the-badge" height="20" alt="Status: pre-audit, testnet"></a>
  <a href="#quickstart"><img src="https://img.shields.io/badge/getting%20started-guide-4048b5?style=for-the-badge" height="20" alt="Getting started"></a>
  <a href="https://github.com/standing-order-labs/standing-order/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22"><img src="https://img.shields.io/github/issues/standing-order-labs/standing-order/good%20first%20issue?style=for-the-badge&amp;label=good%20first%20issues&amp;color=7057ff" height="20" alt="Open good first issues"></a>
</p>
<!-- markdownlint-enable MD033 MD041 -->

# Standing Order

**Pull-based recurring payments for Stellar. Subscriptions, memberships and salaries as a Soroban primitive.**

Stellar has fast, cheap stablecoin payments, but no standard way to say *"charge me 10 USDC every month until I cancel."*
Standing Order is an open-source Soroban contract that fills that gap: merchants publish plans, subscribers opt in once, and anyone can trigger each due payment. Funds move straight from subscriber to merchant, and the contract never holds a balance.

> **Status:** `v0.3.0` is a hardened testnet release, not production software. It has **not been audited**. Do not use it with real funds.

**Live on testnet:** contract `CCBRIU3PTRLFZIE7FH2FNEW4L4TXZUIZZYDIC4WY67NT6ECLVGFOO25I` (details in [`docs/deployments/testnet.md`](docs/deployments/testnet.md)).
**Live demo:** <https://standing-order-six.vercel.app/>

## Why it matters

- **Real demand.** Software subscriptions, creator memberships, rent, payroll and utilities are all recurring payments. Stablecoin rails are only useful for them if renewals can happen without a manual signature each time.
- **Trust-minimized.** Subscribers keep custody. The merchant can only pull the plan amount, once per period, within the token allowance the subscriber granted. Cancelling is one call.
- **Composable.** Works with any SEP-41 token (USDC, EURC, local-currency assets) and emits indexer-friendly events.

## Design choices

- **One shared contract for all merchants**, not a factory of per-merchant contracts: cheaper and easier to audit.
- **Pull model via token allowance**, not escrow: no locked funds and no custody risk.
- **Permissionless `charge`**: anyone (a keeper bot, the merchant, the subscriber) can trigger a due payment. Destination, amount and timing are fixed by the plan, so the caller cannot change them.
- **First period paid on `subscribe`**, so merchants are paid immediately and the subscriber's balance is verified up front. A merchant can opt a plan into a free trial instead, which defers the first payment to the end of the trial.
- **Missed periods are skipped, never back-billed**, to avoid surprise multi-month charges after keeper downtime.
- **No upgrade path**, by design. A two-step admin role is limited to initial setup, token allow-list management, and emergency pause/unpause controls.

## Related work

Other recurring-payment and streaming projects exist in the Stellar ecosystem. Standing Order focuses on a small, auditable, token-agnostic subscription primitive plus open keeper tooling, rather than a full billing platform.

## How it works

```text
Merchant                    Subscriber                 Keeper (anyone)
   |  create_plan(token, amount, period)                     |
   |------------------------>|                               |
   |                         | subscribe_with_approval(plan_id, allowance, expiry)
   |                         |   -> approves future charges and pays period 1
   |                         | (or approve(contract, ...) then subscribe(plan_id))
   |                         |                               |
   |                         |        (one period later)     |
   |                         |                               | charge(sub_id)
   |<-------------------------- transfer_from(subscriber -> merchant)
   |                         | cancel(sub_id) at any time    |
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for storage layout, authorization model, and security notes. The full [`docs/API.md`](docs/API.md) reference documents every public function with its caller, parameters, errors and events. A developer integrating against a live deployment should start with [`docs/INTEGRATION.md`](docs/INTEGRATION.md) instead, which walks through creating a plan, subscribing, running a keeper, and cancelling. Indexer authors can use the typed [event schema](docs/EVENT_SCHEMA.md) to decode contract logs. Practical answers about transaction fees, failed charges, cancellation, allowance revocation, and other operational questions live in [`docs/FAQ.md`](docs/FAQ.md). To exercise the live testnet contract yourself, step by step, see [`docs/TESTNET_WALKTHROUGH.md`](docs/TESTNET_WALKTHROUGH.md).

Subscribers can use the [`subscriber guide`](docs/SUBSCRIBER_GUIDE.md) for allowance, status and cancellation safety. Wallet developers should read the [`wallet integration notes`](docs/WALLET_INTEGRATION.md), and teams comparing custody models can start with [`design alternatives`](docs/DESIGN_ALTERNATIVES.md).

## Contract API (`subscription-manager`)

| Function          | Caller     | Description                                                       |
| ----------------- | ---------- | ----------------------------------------------------------------- |
| `__constructor` | deployer, initial admin | Set the contract admin, once, at deployment. |
| `nominate_admin` | current admin | Nominate a new admin in a two-step transfer. |
| `accept_admin` | pending admin | Accept a pending admin nomination and clear the pending role. |
| `pause` | current admin | Pause plan creation, subscriptions, and charges. |
| `unpause` | current admin | Resume plan creation, subscriptions, and charges. |
| `allow_token` | current admin | Add a SEP-41 token to the deployment allow-list. |
| `disallow_token` | current admin | Remove a token from the allow-list; existing plans are unaffected. |
| `create_plan` | merchant | Publish a plan (token, amount, period). Requires an allowed token and returns `plan_id`. |
| `set_max_subscribers` | merchant | Set or remove a plan's active-subscription cap. |
| `deactivate_plan` | merchant | Stop new subscriptions and further charges on a plan. |
| `set_trial_period` | merchant | Set or remove the free-trial period for new subscribers. |
| `set_plan_metadata_hash` | merchant | Set a hash of a plan's off-chain terms so subscribers can verify them. |
| `nominate_merchant` | merchant | Nominate a new merchant for a plan (step 1 of a two-step transfer). |
| `cancel_merchant_nomination` | merchant | Withdraw a pending plan transfer. |
| `accept_merchant` | nominee | Accept a plan; later charges and new subscriptions pay the new merchant. |
| `subscribe` | subscriber | Enroll in a plan; pay the first period or start a free trial. Returns `sub_id`. |
| `subscribe_with_approval` | subscriber | Grant a bounded allowance for future charges and enroll under one authorization. |
| `cancel` | subscriber | Cancel an active subscription. |
| `cancel_many` | subscriber | Cancel up to 25 of your subscriptions in one transaction, all or nothing. |
| `charge` | anyone | Pull the next payment once due. Missed periods are skipped. |
| `charge_many` | anyone | Try to charge up to 25 subscriptions, with a result for each one. |
| `bump_subscription` | anyone | Extend the subscription and linked plan TTLs without changing stored values. |
| `get_plan` | anyone | Read a plan by `plan_id`. |
| `get_subscription` | anyone | Read a subscription by `sub_id`. |
| `get_subscription_status` | anyone | Read whether a subscription is active, due, cancelled, or paused. |
| `get_plan_metadata_hash` | anyone | Read a plan's off-chain terms hash, if set. |
| `plan_count` | anyone | Return the number of plans created. |
| `subscription_count` | anyone | Return the number of subscriptions created. |
| `active_subscriber_count` | anyone | Return the active-subscriber count for a plan. |
| `list_subscriptions` | anyone | Page subscription ids for a subscriber in creation order. |
| `list_plans` | anyone | Page plan ids for a merchant in the order they were created or received. |
| `is_due` | anyone | Check whether a subscription passes the time and status checks for `charge`. |
| `get_admin` | anyone | Read the current admin, if initialized. |
| `get_pending_admin` | anyone | Read the pending admin nomination, if present. |
| `get_pending_merchant` | anyone | Read a plan's pending merchant nomination, if present. |
| `is_paused` | anyone | Return whether the contract is paused. |
| `is_token_allowed` | anyone | Check whether a token is on the allow-list. |
| `version` | anyone | Return the contract ABI version. |

Errors are listed in the [error codes table](docs/ARCHITECTURE.md#error-codes); the canonical definitions live in [`contracts/subscription-manager/src/errors.rs`](contracts/subscription-manager/src/errors.rs).

### One-signature subscription

Clients can approve the bounded allowance needed for future `charge` calls and
subscribe in one signed invocation:

```rust
let sub_id = client.subscribe_with_approval(
    &subscriber,
    &plan_id,
    &future_allowance,
    &live_until_ledger,
);
```

`future_allowance` is in the token's smallest unit and covers only later
charges—the first period is paid directly during subscription. Choose an
absolute `live_until_ledger` that ends after the intended subscription window.
Do not grant an unlimited allowance. The existing separate `approve` then
`subscribe` flow remains available.

## Quickstart

Prerequisites: Rust (stable, 1.91+), the `wasm32v1-none` target, and [`stellar-cli`](https://developers.stellar.org/docs/tools/cli) 25.2+.

```bash
git clone https://github.com/standing-order-labs/standing-order.git
cd standing-order

rustup target add wasm32v1-none
cargo test --workspace        # run the test suite
./scripts/build.sh            # build + optimize WASM

# Deploy to testnet
stellar keys generate deployer --network testnet --fund
./scripts/deploy.sh subscription-manager testnet deployer
```

To call the contract from TypeScript, use [`@standing-order/sdk`](packages/sdk/README.md): a typed client generated from the testnet deployment, with a create-a-plan-and-subscribe example.

## Repository layout

```text
contracts/subscription-manager/   Soroban contract (lib, types, storage, events, tests)
docs/                             Architecture, roadmap, guides, deployment records
apps/keeper/                      Keeper bot that calls `charge` on due subscriptions
apps/web/                         Next.js demo
packages/react/                   React hooks built on the SDK
packages/sdk/                     @standing-order/sdk: TypeScript client generated from the contract
scripts/                          build / test / deploy helpers
.github/                          CI, issue + PR templates, Dependabot
```

## Components

| Component                 | Purpose                                                  | Status  |
| ------------------------- | -------------------------------------------------------- | ------- |
| Contracts                 | Soroban contracts                                        | Active, in [`contracts/`](contracts/subscription-manager/README.md) |
| SDK                       | TypeScript SDK generated from the contract bindings      | Active, in [`packages/sdk`](packages/sdk/README.md) |
| Keeper                    | Keeper bot that scans subscriptions and calls `charge`   | Active, in [`apps/keeper`](apps/keeper/README.md) |
| Web demo                  | Next.js demo with Freighter on testnet                   | In progress, in [`apps/web`](apps/web/README.md) |

## Roadmap

Short version: v0.1 base contract, v0.2 hardening and fuzzing, v0.3 TypeScript SDK and keeper bot, v0.4 plan upgrades and trials, v1.0 audit and mainnet. Details in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Contributing

Contributions are welcome. New contributors should begin with the
[contributor workflow guide](docs/CONTRIBUTING_GUIDE.md), then read
[`CONTRIBUTING.md`](CONTRIBUTING.md) before claiming an issue. Please
report security issues privately as described in [`SECURITY.md`](SECURITY.md).

## License

Licensed under the [Apache License 2.0](LICENSE).
