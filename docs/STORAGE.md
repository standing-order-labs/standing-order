# Storage layout

This page lists every [`DataKey`](../contracts/subscription-manager/src/types.rs) variant and its stored value. The storage classes and TTL behavior are implemented in [`storage.rs`](../contracts/subscription-manager/src/storage.rs).

## TTL policy

Soroban TTLs are measured in ledgers. The contract uses a threshold of 15 days (259,200 ledgers) and extends TTLs to 30 days (518,400 ledgers), using 17,280 ledgers per day. At roughly five seconds per ledger, those are approximate wall-clock durations.

All instance entries share the contract instance TTL. Entrypoints that call `extend_instance` refresh it to 30 days when it falls below the 15-day threshold. The instance can expire if it is not renewed.

Each persistent entry has its own TTL. Its storage helper extends it to 30 days when it falls below the 15-day threshold on reads that find the entry and on writes. Entries can expire independently if they are not accessed or written. A missing key is not created by a read.

| `DataKey` variant | Scope | Storage | Stored value | TTL and lifecycle |
| --- | --- | --- | --- | --- |
| `PlanCount` | Contract-wide shared counter | Instance | `u64` | Shared instance TTL; defaults to `0` and stores the last issued plan ID. |
| `SubCount` | Contract-wide shared counter | Instance | `u64` | Shared instance TTL; defaults to `0` and stores the last issued subscription ID. |
| `Admin` | Contract-wide shared setting | Instance | `Address` | Shared instance TTL; set by the constructor, then changed only through admin transfer. |
| `PendingAdmin` | Contract-wide shared setting | Instance | `Address` | Shared instance TTL; absent until nominated and removed when the nomination is accepted. |
| `Paused` | Contract-wide shared setting | Instance | `bool` | Shared instance TTL; defaults to `false`. |
| `ActiveSubs(plan_id)` | Per plan | Persistent | `u32` | Independent persistent TTL; defaults to `0` when absent and is extended on reads of existing values and writes. |
| `Plan(plan_id)` | Per plan | Persistent | `Plan` | Independent persistent TTL; extended on reads of existing values and writes. `bump_subscription` also renews the linked plan. |
| `PlansOf(merchant)` | Per merchant index | Persistent | `Vec<u64>` | Independent persistent TTL; extended on reads and writes. Transferred plans are removed from the old merchant's list; the key is removed when the list becomes empty. |
| `Sub(sub_id)` | Per subscription | Persistent | `Subscription` | Independent persistent TTL; extended on reads of existing values and writes. `bump_subscription` also renews the subscription. |
| `SubscriptionsOf(subscriber)` | Per subscriber index | Persistent | `Vec<u64>` | Independent persistent TTL; extended on reads and writes. Retains subscription IDs in creation order, including cancelled subscriptions. |
| `ActiveSubscription(subscriber, plan_id)` | Per subscriber/plan pair | Persistent | `u64` | Independent persistent TTL; extended on reads of existing values and writes, and removed when the subscription is cancelled. |
| `AllowedToken(token)` | Per token | Persistent | `bool` | Independent persistent TTL; a present key stores `true` and is extended when found or allowed. Disallowing the token removes the key. |
| `PendingMerchant(plan_id)` | Per plan | Persistent | `Address` | Independent persistent TTL; extended on reads of existing values and writes, and removed when the nomination is accepted or withdrawn. |
| `PlanMetadataHash(plan_id)` | Per plan | Persistent | `BytesN<32>` | Independent persistent TTL; absent until set and extended on reads of existing values and writes. |

`bump_subscription(sub_id)` is permissionless. It renews the subscription, its linked plan, and the shared instance TTL without changing their values. It does not renew other persistent entries such as indexes or metadata. Persistent records are therefore not permanent: applications should continue using the contract's normal operations to keep the entries they rely on alive.
