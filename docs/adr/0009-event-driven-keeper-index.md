# ADR 0011: Event-driven keeper index

**Status:** Accepted  
**Date:** 2025-01-01

> The repository already uses the filename `0009-two-step-plan-transfer.md` for
> the plan-transfer decision. This decision keeps the issue-requested filename
> for compatibility, but is numbered ADR 0011 so that two decisions do not share
> an identity in the index.

## Context

The keeper must find subscriptions that may be due without simulating every
subscription on every tick. A full `subscription_count` scan is expensive as the
subscriber set grows, and RPC providers may retain contract events for only a
bounded period. The keeper therefore needs both an efficient steady-state index
and an explicit recovery path when its event cursor falls behind.

## Decision

The keeper maintains a durable, event-driven candidate index.

1. `Subscribed` events add a subscription to the candidate set. `Cancelled` and
   `PlanDeactivated` events remove candidates that can no longer be charged;
   `Charged` events update the candidate's observed plan information.
2. The JSON state file stores the event cursor, the last event ID, candidates,
   failure/backoff information and the tick summary. State is written through a
   temporary file and rename so a process interruption does not leave a partial
   state file.
3. Each tick reads the latest ledger and requests events from the next ledger
   after the stored cursor. The first run (or `--force-backfill`) scans the
   bounded `DEFAULT_BACKFILL_WINDOW` (120,960 ledgers, approximately seven days
   at five seconds per ledger). A cursor gap larger than
   `DEFAULT_GAP_WINDOW` (17,280 ledgers, approximately one day) uses that gap
   window instead of attempting an unbounded catch-up.
4. Events with the same ledger and `lastEventId` are ignored. This makes retries
   and overlapping pages idempotent without pretending that event delivery is
   exactly once.
5. When event history is unavailable or the candidate index needs rebuilding,
   operators run `--reconcile`. Reconciliation scans `subscription_count` and
   rebuilds the candidates with `is_due` checks. It preserves the cursor, so a
   reconciliation does not rewind already processed event history.

The keeper never has privileged contract authority: `charge` remains a
permissionless contract call and the keeper account only pays transaction fees.
Missing events must therefore be treated as an incomplete index, not as proof
that a subscription does not exist.

## RPC retention and recovery

Event retention is an RPC-provider property, not a contract guarantee. A
provider can prune events before a stopped keeper resumes, and a persisted
cursor can consequently point outside the provider's available history. The
bounded backfill and gap warning make this visible, while `--reconcile` provides
the recovery procedure. Operators should alert on repeated gap warnings and
keep the state file backed up with the same care as the keeper configuration.

## Consequences

### Benefits

- Normal ticks inspect only event pages and the active candidate set instead of
  scanning every subscription ID.
- Replayed pages are safe because event IDs and candidate updates are
  idempotent.
- A retention gap has a documented, deterministic recovery path.

### Costs and risks

- The keeper depends on an RPC endpoint that supports `getEvents`; an endpoint
  with short retention increases reconciliation frequency.
- The state file is operational state. It must be writable by the keeper,
  protected from other users, persisted across container replacement and
  included in backup/restore procedures.
- A reconciliation is more expensive than a normal tick and should be run
  deliberately, preferably in dry-run mode first.

## Alternatives considered

- **Scan every subscription on every tick:** simple, but scales linearly and
  creates unnecessary simulations.
- **Treat the event stream as the source of truth forever:** rejected because
  RPC retention and outages can make historical events unavailable.
- **Store the index on-chain:** rejected because the keeper's candidate set is
  derived operational state and does not need to increase contract storage or
  fees.
