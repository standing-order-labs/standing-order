# Contract flows

Step-by-step sequence diagrams for the main flows of the `subscription-manager` contract. Entrypoint names
match [`lib.rs`](../contracts/subscription-manager/src/lib.rs), and token calls are SEP-41 operations made by
the contract or by the client.

See [ARCHITECTURE.md](ARCHITECTURE.md) for components, storage and the authorization model, and
[EVENT_SCHEMA.md](EVENT_SCHEMA.md) for the events named below.

## Create a plan and subscribe

Plans start without a trial. The merchant can set one before a subscriber joins.
Without a trial, the subscriber pays the first period immediately by `transfer`.

`subscribe_with_approval` sets the token allowance and subscribes in one call.
Plain `subscribe` leaves the allowance alone. A separate `approve` is needed
only if the allowance is missing, expired or insufficient. Each
approval replaces the allowance shared by this subscriber's plans on the
same token and contract.

```mermaid
sequenceDiagram
    autonumber
    actor M as Merchant
    actor S as Subscriber
    participant C as subscription-manager
    participant T as SEP-41 token

    M->>C: create_plan(merchant, token, amount, period)
    Note over C: Merchant auth, allow-listed token, positive amount, valid period
    Note over C: Emit PlanCreated
    C-->>M: plan_id

    opt Free trial
        M->>C: set_trial_period(plan_id, trial_period)
        Note over C: Emit TrialPeriodSet
    end

    alt subscribe_with_approval
        S->>C: subscribe_with_approval(subscriber, plan_id, allowance, live_until_ledger)
        Note over C: Active plan, no duplicate active subscription, free slot
        C->>T: approve(subscriber, contract, allowance, live_until_ledger)
    else subscribe
        opt Allowance needs updating
            S->>T: approve(subscriber, contract, allowance, live_until_ledger)
        end
        S->>C: subscribe(subscriber, plan_id)
        Note over C: Active plan, no duplicate active subscription, free slot
    end

    alt plan without a trial
        C->>T: transfer(subscriber, merchant, amount)
    else plan with a trial
        Note over C: No transfer now, the first charge is due when the trial ends
    end

    Note over C: Store subscription and emit Subscribed
    C-->>S: sub_id
```

## Charge

Anyone can call `charge` once a payment is due. The contract reads the
amount and current merchant from the plan. A plan transfer can therefore
change who receives the next payment.

The contract computes the next due time before moving funds. It adds one
period to the previous due time if that lands in the future. Otherwise it
uses the current ledger timestamp plus one period. A late call collects
only one payment.

```mermaid
sequenceDiagram
    autonumber
    actor K as Keeper
    participant C as subscription-manager
    participant T as SEP-41 token

    K->>C: charge(sub_id)
    Note over C: Check plan, subscription and due time
    Note over C: Compute next due time or return ScheduleOverflow
    C->>T: transfer_from(contract, subscriber, merchant, amount)

    alt token call succeeds
        C->>C: Store next_charge and increment charges
        Note over C: Emit Charged
        C-->>K: ()
    else token call fails
        C-->>K: PaymentFailed
        Note over C: No subscription state changes
    end
```

`charge_many(sub_ids)` accepts up to 25 IDs. It returns one `ChargeManyResult`
per ID in input order. If one item fails, the contract continues with the next.
A larger batch returns `BatchTooLarge` before any charge.

## Cancel

Only the subscriber can cancel an active subscription, including while the
contract is paused. Cancellation leaves the token allowance unchanged.
Before setting it to zero, check whether another active subscription still
uses it. Revoking a shared allowance would also stop those payments.
See [Allowance revocation](ALLOWANCE_REVOCATION.md).

```mermaid
sequenceDiagram
    autonumber
    actor S as Subscriber
    participant C as subscription-manager
    participant T as SEP-41 token

    S->>C: cancel(sub_id)
    Note over C: Subscriber auth, existing and active subscription
    C->>C: status = Cancelled, remove the active index entry, decrement the active subscriber count
    Note over C: Emit Cancelled
    C-->>S: ()

    opt No other subscription needs the allowance
        S->>T: approve(subscriber, contract, 0, live_until_ledger)
    end
```

`cancel_many(subscriber, sub_ids)` checks up to 25 IDs before writing any
changes. A missing, repeated, inactive or differently owned subscription
leaves the entire batch untouched.

## Pause and resume

The admin can pause and resume the contract without a token call.
While paused, `create_plan`, `subscribe`, `subscribe_with_approval`,
`charge`, `nominate_merchant` and `accept_merchant` return `ContractPaused`.
For up to 25 IDs, `charge_many` reports that error for each item.
Cancellation, TTL extensions and plan deactivation remain available.

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    actor U as User
    participant C as subscription-manager

    A->>C: pause()
    Note over C: Admin auth, AlreadyPaused if already paused
    C-->>A: ()

    U->>C: charge(sub_id)
    C-->>U: ContractPaused

    U->>C: cancel(sub_id)
    C-->>U: ()
    Note over U,C: The subscriber can still cancel an active subscription

    A->>C: unpause()
    Note over C: Admin auth, NotPaused if not paused
    C-->>A: ()
```
