# Contract flows

Step-by-step sequence diagrams for the main flows of the `subscription-manager` contract. Entrypoint names
match [`lib.rs`](../contracts/subscription-manager/src/lib.rs), and token calls are SEP-41 operations made by
the contract or by the client.

See [ARCHITECTURE.md](ARCHITECTURE.md) for components, storage and the authorization model, and
[EVENT_SCHEMA.md](EVENT_SCHEMA.md) for the events named below.

## Create a plan and subscribe

A merchant creates a plan, then a subscriber joins it. `subscribe_with_approval` grants the allowance for
future charges and subscribes under one authorization; with plain `subscribe` the client approves the token
separately. The first period is paid immediately with a direct token `transfer`, unless the plan has a free
trial. The allowance only covers later `charge` calls.

```mermaid
sequenceDiagram
    autonumber
    actor M as Merchant
    actor S as Subscriber
    participant C as subscription-manager
    participant T as SEP-41 token

    M->>C: create_plan(merchant, token, amount, period)
    Note over C: Merchant auth, allow-listed token, positive amount, valid period
    C-->>M: plan_id
    Note over M,C: PlanCreated

    alt subscribe_with_approval
        S->>C: subscribe_with_approval(subscriber, plan_id, allowance, live_until_ledger)
        Note over C: Active plan, no duplicate active subscription, free slot
        C->>T: approve(subscriber, contract, allowance, live_until_ledger)
    else approve, then subscribe
        S->>T: approve(subscriber, contract, allowance, live_until_ledger)
        S->>C: subscribe(subscriber, plan_id)
        Note over C: Active plan, no duplicate active subscription, free slot
    end

    alt plan without a trial
        C->>T: transfer(subscriber, merchant, amount)
    else plan with a trial
        Note over C: No transfer now, the first charge is due when the trial ends
    end

    C-->>S: sub_id
    Note over S,C: Subscribed
```

## Charge

`charge` is permissionless: a keeper, the merchant or the subscriber can call it once the subscription is
due. The contract pulls the period amount from the subscriber's allowance and pays the merchant directly;
the plan, destination and amount are fixed by stored state, not by the caller.

```mermaid
sequenceDiagram
    autonumber
    actor K as Keeper
    participant C as subscription-manager
    participant T as SEP-41 token

    K->>C: charge(sub_id)
    Note over C: Permissionless. Active subscription on an active plan, and a due charge
    C->>T: transfer_from(contract, subscriber, merchant, amount)

    alt token call succeeds
        C->>C: next_charge = next schedule, charges + 1
        C-->>K: ()
        Note over C: Charged
    else token call fails
        C-->>K: PaymentFailed
        Note over C: No subscription state changes
    end
```

`charge_many(sub_ids)` runs the same flow for up to 25 ids, skips the ones that fail and returns one
`ChargeManyResult` per supplied id.

## Cancel

Only the subscription's subscriber can cancel, and cancelling always works, including while the contract
is paused. The contract does not call the token here: the allowance lives on the token, so a client that
wants to revoke it must call `approve` with a zero amount.

```mermaid
sequenceDiagram
    autonumber
    actor S as Subscriber
    participant C as subscription-manager
    participant T as SEP-41 token

    S->>C: cancel(sub_id)
    Note over C: Subscriber auth, existing and active subscription
    C->>C: status = Cancelled, remove the active index entry, decrement the active subscriber count
    C-->>S: ()
    Note over S,C: Cancelled

    opt Revoke the allowance
        S->>T: approve(subscriber, contract, 0, live_until_ledger)
    end
    Note over S,T: Allowances live on the token, cancelling does not revoke them
```

`cancel_many(subscriber, sub_ids)` cancels up to 25 subscriptions with one authorization and has the same
per-subscription effect. It is all or nothing: a bad id anywhere in the list leaves every subscription
untouched.

## Pause and resume

The admin pauses the contract with `pause` and resumes it with `unpause`. Neither call touches a token:
they only flip the `Paused` flag in instance storage. While paused, `create_plan`, `subscribe`,
`subscribe_with_approval`, `charge` (and each item of `charge_many`), `nominate_merchant` and
`accept_merchant` return `ContractPaused`. Cancelling, TTL bumps and plan management that does not move
funds stay available.

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    actor U as User
    participant C as subscription-manager

    A->>C: pause()
    Note over C: Admin auth, AlreadyPaused if already paused
    C-->>A: ()

    U->>C: create_plan, subscribe, charge, nominate_merchant, accept_merchant
    C-->>U: ContractPaused

    U->>C: cancel, cancel_many
    C-->>U: ()
    Note over U,C: Cancelling still works while paused

    A->>C: unpause()
    Note over C: Admin auth, NotPaused if not paused
    C-->>A: ()
```
