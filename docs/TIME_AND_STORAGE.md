# Ledger time, timestamps and TTL

New Soroban contributors often mix up two clocks that live side by side in the
contract:

- the **ledger timestamp** (`env.ledger().timestamp()`), measured in seconds
  since 1970, which drives the billing schedule (`next_charge`); and
- the **ledger sequence** (`env.ledger().sequence()`), an ever-increasing
  ledger counter, which measures storage time-to-live (TTL) and the token
  allowance's `live_until_ledger`.

This page explains both, why charges use timestamps, how TTL extension keeps
stored plans and subscriptions alive, and what archival means. Every statement
is checked against `contracts/subscription-manager/src/storage.rs`.

## The two clocks

| Clock | Source | Unit | Used for |
| ----- | ------ | ---- | -------- |
| Ledger timestamp | `env.ledger().timestamp()` | Seconds since 1970 (UNIX time) | `next_charge`, billing period, whether a subscription is due |
| Ledger sequence | `env.ledger().sequence()` | Ledger counter | Storage TTL, `live_until_ledger` token allowance |

A Soroban ledger closes roughly every five seconds, so one day is about
`17_280` ledgers (`contracts/subscription-manager/src/storage.rs:8`). The two
clocks are independent: the timestamp tells the contract *when* the next charge
is due; the sequence tells it *how long* a storage entry survives before it may
be archived.

## Why charges use timestamps

A subscription's `next_charge` is stored as a ledger timestamp in seconds
(`contracts/subscription-manager/src/types.rs:48`):

```rust
/// Ledger timestamp (seconds) from which the next charge may be pulled.
pub next_charge: u64,
```

On every `charge`, the contract reads the current time:

```rust
let now = env.ledger().timestamp();
if now < sub.next_charge {
    return Err(Error::NotDue);
}
```

(`contracts/subscription-manager/src/lib.rs:523`)

Because the schedule is expressed in seconds, a plan can be described as
"charge every N days, months or years" without caring how many ledgers close in
between. Missed periods are skipped, not back-billed: after a charge at `now`,
the next charge is `next_charge + period` if that is still in the future,
otherwise it is `now + period` (`contracts/subscription-manager/src/lib.rs:50`).

Timestamps also keep the arithmetic far from `u64::MAX`: the longest allowed
period is ten years
(`contracts/subscription-manager/src/lib.rs:40`), so `now + period` cannot
overflow until ledger timestamps are hundreds of billions of years past 1970.

Timestamps are not used for storage expiry. Storage TTLs are measured in
ledgers, not seconds, because the ledger sequence is the clock the Soroban
host advances deterministically; wall time is not reliable inside a contract.

## Storage TTL and archival

Every contract storage entry carries a time-to-live (TTL) measured in ledgers.
When an entry's TTL reaches zero, the entry is evicted to **archival storage**:
it is no longer readable or writable until someone pays to restore it. An entry
that has never had its TTL extended can expire in a matter of days.

The contract bumps TTLs on read and write so entries it still needs do not
expire. The constants live in `storage.rs`:

```rust
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 15 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;
```

(`contracts/subscription-manager/src/storage.rs:8-10`)

- `DAY_IN_LEDGERS` — ledgers in one day (~5-second ledgers).
- `TTL_THRESHOLD` — extend an entry once its remaining TTL drops below 15 days
  of ledgers.
- `TTL_EXTEND_TO` — bump the entry back to 30 days of ledgers.

`extend_ttl(threshold, extend_to)` only extends when the current TTL is below
`threshold`, so a frequently accessed entry is not extended on every call.

## TTL extension diagram

The diagram below follows one persistent entry (a `Plan`, `Subscription` or
similar key) through reads and writes. `now` is the current ledger sequence.

```mermaid
stateDiagram-v2
    state "Near expiry" as NearExpiry
    [*] --> Fresh: entry written, TTL = 30 days
    Fresh --> NearExpiry: TTL falls below 15-day threshold
    NearExpiry --> Fresh: extend_ttl(15d, 30d) bumps back to 30 days
    NearExpiry --> Archived: TTL reaches 0, entry moves to archival storage
    Archived --> Fresh: restore pays to bring the entry back
```

In code, `extend_instance` bumps the instance storage:

```rust
pub fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}
```

(`contracts/subscription-manager/src/storage.rs:12`)

And every persistent read/write extends the touched entry:

```rust
env.storage()
    .persistent()
    .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
```

For example, `get_plan` extends the plan's TTL only when the plan exists
(`storage.rs:48`), `set_plan` extends it after writing (`storage.rs:61`), and
`bump_subscription` extends both the subscription and its plan without changing
either value (`storage.rs:137`).

Anyone may call `bump_subscription` — keeper, merchant or subscriber — to keep
untouched entries from expiring.

## Timestamp vs TTL at a glance

| | Ledger timestamp | Storage TTL |
| ----- | ---------------- | ----------- |
| Source | `env.ledger().timestamp()` | Ledger sequence |
| Unit | Seconds since 1970 | Ledgers (~5s each) |
| Drives | Billing schedule (`next_charge`) | How long an entry survives in storage |
| Contract constants | `MIN_PERIOD_SECS`, `MAX_PERIOD_SECS` | `DAY_IN_LEDGERS`, `TTL_THRESHOLD`, `TTL_EXTEND_TO` |
| Expires? | No | Yes — entry is archived at TTL 0 |
| Kept alive by | Nothing (time passes) | `extend_ttl` on read/write and `bump_subscription` |

## Related reading

- [ARCHITECTURE.md](ARCHITECTURE.md) — components, storage layout, authorization model
- [FLOWS.md](FLOWS.md) — sequence diagrams for subscribe, charge, cancel and pause
- [contracts/subscription-manager/src/storage.rs](../contracts/subscription-manager/src/storage.rs) — TTL constants and extension logic
- [contracts/subscription-manager/src/lib.rs](../contracts/subscription-manager/src/lib.rs) — schedule math and charge flow
