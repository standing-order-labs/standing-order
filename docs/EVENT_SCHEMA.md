# Contract event schema

The `subscription-manager` contract emits typed Soroban contract events. The
first topic is the snake-case event name generated from the Rust event type;
fields marked **topic** follow it in the order shown. Remaining fields are in
the event data value. Address values are Stellar `G...` or `C...` strings after
XDR decoding, and amounts are signed 128-bit token units.

| Event | Topic tuple after event name | Data fields |
| --- | --- | --- |
| `PlanCreated` | `plan_id` | `merchant`, `token`, `amount`, `period` |
| `PlanDeactivated` | `plan_id` | — |
| `TrialPeriodSet` | `plan_id` | `trial_period` |
| `MaxSubscribersSet` | `plan_id` | `max_subscribers` (`null` removes the cap) |
| `Subscribed` | `sub_id`, `plan_id` | `subscriber` |
| `Charged` | `sub_id` | `amount`, `charges`, `next_charge` |
| `Cancelled` | `sub_id` | — |
| `TokenAllowed` | `token` | — |
| `TokenDisallowed` | `token` | — |

The event's contract address is the `subscription-manager` contract ID. The
timestamp and ledger sequence belong to the surrounding RPC event record, not
to the event data. Consumers should retain those values for ordering and
reconciliation, and should treat unknown event names or extra fields as a
forward-compatible schema change rather than dropping the whole ledger.
