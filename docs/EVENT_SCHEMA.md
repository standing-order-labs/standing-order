# Contract event schema

This is the indexer-facing schema for events emitted by
`subscription-manager`. It is derived from
[`contracts/subscription-manager/src/events.rs`](../contracts/subscription-manager/src/events.rs);
that file is the source of truth for event fields and `#[topic]` annotations.

## Encoding conventions

Every event uses Soroban SDK's default `#[contractevent]` encoding:

1. Topic 0 is the fixed lower-snake-case event name.
2. Each field marked `#[topic]` follows in declaration order.
3. Fields not marked `#[topic]` form a symbol-keyed data map.

The examples below are JSON-friendly projections, rather than raw XDR. Addresses
are shown as quoted StrKey placeholders. `u64` and `i128` values are decimal
strings so consumers do not lose precision in JavaScript; `u32` values are JSON
numbers. An empty object means the event has no data fields.

## `PlanCreated`

Emitted by `create_plan` after the plan is stored.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `plan_created` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | `merchant` | `Address` |
| Data | `token` | `Address` |
| Data | `amount` | `i128` |
| Data | `period` | `u64` |

```json
{
  "event": "plan_created",
  "topics": ["plan_created", "1"],
  "data": {
    "merchant": "<merchant-address>",
    "token": "<token-contract-address>",
    "amount": "10000000",
    "period": "2592000"
  }
}
```

## `PlanDeactivated`

Emitted by `deactivate_plan` after the plan's `active` flag is set to
`false`.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `plan_deactivated` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | none | empty map |

```json
{
  "event": "plan_deactivated",
  "topics": ["plan_deactivated", "1"],
  "data": {}
}
```

## `Subscribed`

Emitted by `subscribe` after the first payment succeeds, or by a successful
free-trial enrollment.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `subscribed` | `Symbol` |
| Topic 1 | `sub_id` | `u64` |
| Topic 2 | `plan_id` | `u64` |
| Data | `subscriber` | `Address` |

```json
{
  "event": "subscribed",
  "topics": ["subscribed", "1", "1"],
  "data": {
    "subscriber": "<subscriber-address>"
  }
}
```

## `Charged`

Emitted by `charge` after a due payment succeeds and the subscription schedule
is advanced.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `charged` | `Symbol` |
| Topic 1 | `sub_id` | `u64` |
| Data | `amount` | `i128` |
| Data | `charges` | `u32` |
| Data | `next_charge` | `u64` |

```json
{
  "event": "charged",
  "topics": ["charged", "1"],
  "data": {
    "amount": "10000000",
    "charges": 2,
    "next_charge": "1702592000"
  }
}
```

## `Cancelled`

Emitted by `cancel` after the subscription status changes to `Cancelled`.
`cancel_many` emits one `Cancelled` event for each subscription it cancels,
in the order of the supplied list, with the same shape as a single `cancel`.
A `cancel_many` call that fails cancels nothing and emits no events, and an
empty list emits none.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `cancelled` | `Symbol` |
| Topic 1 | `sub_id` | `u64` |
| Data | none | empty map |

```json
{
  "event": "cancelled",
  "topics": ["cancelled", "1"],
  "data": {}
}
```

## `TrialPeriodSet`

Emitted by `set_trial_period` after the trial setting is stored. It affects
new subscriptions only.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `trial_period_set` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | `trial_period` | `u64` |

```json
{
  "event": "trial_period_set",
  "topics": ["trial_period_set", "1"],
  "data": {
    "trial_period": "604800"
  }
}
```

## `TokenAllowed`

Emitted by `allow_token` after a SEP-41 token is added to the plan allow-list.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `token_allowed` | `Symbol` |
| Topic 1 | `token` | `Address` |
| Data | none | empty map |

```json
{
  "event": "token_allowed",
  "topics": ["token_allowed", "<token-contract-address>"],
  "data": {}
}
```

## `TokenDisallowed`

Emitted by `disallow_token` after a token is removed from the plan allow-list.
Existing plans and subscriptions that use the token are unaffected.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `token_disallowed` | `Symbol` |
| Topic 1 | `token` | `Address` |
| Data | none | empty map |

```json
{
  "event": "token_disallowed",
  "topics": ["token_disallowed", "<token-contract-address>"],
  "data": {}
}
```

## `MaxSubscribersSet`

Emitted by `set_max_subscribers` after a plan's active-subscriber cap changes.
When the cap is removed, `max_subscribers` is `None` and is omitted from the
default sparse event data map.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `max_subscribers_set` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | `max_subscribers` | `Option<u32>` |

```json
{
  "event": "max_subscribers_set",
  "topics": ["max_subscribers_set", "1"],
  "data": {
    "max_subscribers": 250
  }
}
```

When the cap is removed, the data projection is `{}`.

## `MerchantNominated`

Emitted by `nominate_merchant` when a plan's merchant nominates another account
to take over the plan. A later nomination for the same plan replaces this one;
indexers should treat the latest `merchant_nominated` event for a plan as the
pending nomination until a `plan_transferred` or
`merchant_nomination_cancelled` event for that plan follows.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `merchant_nominated` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | `merchant` | `Address` |
| Data | `nominee` | `Address` |

```json
{
  "event": "merchant_nominated",
  "topics": ["merchant_nominated", "1"],
  "data": {
    "merchant": "<current-merchant-address>",
    "nominee": "<nominee-address>"
  }
}
```

## `MerchantNominationCancelled`

Emitted by `cancel_merchant_nomination` after the merchant withdraws a pending
nomination. The plan is unchanged.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `merchant_nomination_cancelled` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | `nominee` | `Address` |

```json
{
  "event": "merchant_nomination_cancelled",
  "topics": ["merchant_nomination_cancelled", "1"],
  "data": {
    "nominee": "<nominee-address>"
  }
}
```

## `PlanTransferred`

Emitted by `accept_merchant` after the nominee accepts. From this event on,
`to` is the plan's merchant: every later `charged` event for the plan's
subscriptions pays `to`, and `PlanCreated.merchant` no longer names the
current merchant. The plan's token, amount and period are unchanged.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `plan_transferred` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | `from` | `Address` |
| Data | `to` | `Address` |

```json
{
  "event": "plan_transferred",
  "topics": ["plan_transferred", "1"],
  "data": {
    "from": "<previous-merchant-address>",
    "to": "<new-merchant-address>"
  }
}
```

## `PlanMetadataHashSet`

Emitted by `set_plan_metadata_hash` after the plan's merchant sets or
replaces the 32-byte hash of its off-chain terms document. A second call for
the same plan emits this event again with the new hash; there is no separate
"removed" event, since the setter only replaces, never clears.

| Location | Field | Soroban type |
| --- | --- | --- |
| Topic 0 | fixed event name: `plan_metadata_hash_set` | `Symbol` |
| Topic 1 | `plan_id` | `u64` |
| Data | `hash` | `BytesN<32>` |

```json
{
  "event": "plan_metadata_hash_set",
  "topics": ["plan_metadata_hash_set", "1"],
  "data": {
    "hash": "<64-hex-char SHA-256 digest of the terms document>"
  }
}
```
