# subscription-manager

Soroban contract implementing pull-based recurring payments. See the [root README](../../README.md) for the overview and [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) for design details.

## Authorization model

| Function          | Requires auth from      |
| ----------------- | ----------------------- |
| `create_plan`     | `merchant` argument     |
| `set_trial_period` | the plan's merchant    |
| `deactivate_plan` | the plan's merchant     |
| `subscribe`       | `subscriber` argument   |
| `set_max_subscribers` | the plan's merchant |
| `nominate_merchant` | the plan's merchant |
| `cancel_merchant_nomination` | the plan's merchant |
| `accept_merchant` | the plan's pending nominee |
| `cancel`          | the subscription's subscriber |
| `cancel_many`     | `subscriber` argument (owner of every listed subscription) |
| `charge`          | nobody (permissionless) |

## Error codes

| Code | Name                    | Meaning                                         |
| ---- | ----------------------- | ----------------------------------------------- |
| 1    | `InvalidAmount`         | Amount must be > 0                              |
| 2    | `InvalidPeriod`         | Period below `MIN_PERIOD_SECS` (3600) or above `MAX_PERIOD_SECS` (315360000) |
| 3    | `PlanNotFound`          | Unknown plan id                                 |
| 4    | `PlanInactive`          | Plan was deactivated                            |
| 5    | `SubscriptionNotFound`  | Unknown subscription id                         |
| 6    | `SubscriptionNotActive` | Subscription cancelled                          |
| 7    | `NotDue`                | Next charge time not reached                    |
| 8    | `PaymentFailed`         | Token transfer failed (balance/allowance)       |
| 9    | `PlanAlreadyInactive`   | Plan already deactivated                        |
| 16   | `PlanFull`              | Plan reached its `max_subscribers` cap          |
| 21   | `BatchTooLarge`         | `charge_many` or `cancel_many` given more than 25 ids |
| 22   | `SubscriberMismatch`    | `cancel_many` list holds another subscriber's subscription |
| 23   | `NoPendingMerchant`     | No pending plan transfer to accept or withdraw  |
| 24   | `NomineeIsMerchant`     | A merchant nominated themselves                 |
| 25   | `SelfSubscription`      | A merchant attempted to subscribe to their own plan |

## Events

`PlanCreated`, `PlanDeactivated`, `TrialPeriodSet`, `Subscribed`, `Charged`, `Cancelled`, `MerchantNominated`, `MerchantNominationCancelled`, `PlanTransferred`. Ids are indexed as topics. See [`docs/EVENT_SCHEMA.md`](../../docs/EVENT_SCHEMA.md).

## Develop

```bash
cargo test -p subscription-manager
```
