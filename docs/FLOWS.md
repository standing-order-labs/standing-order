# Interaction flows

Step-by-step sequences for the four core flows, naming the real contract
functions and token calls involved. See [ARCHITECTURE.md](ARCHITECTURE.md)
for the component and lifecycle diagrams these sequences expand on, and
[EVENT_SCHEMA.md](EVENT_SCHEMA.md) for the full event field schema.

## Create plan and subscribe

Two independent authorizations: the merchant creates the plan, then a
subscriber joins it. `subscribe` pays the first period immediately (unless
the plan has a free trial, in which case no token call happens here — see
[Scheduling rules](ARCHITECTURE.md#scheduling-rules)). A subscriber may use
`subscribe_with_approval` instead to also grant the future-charge allowance
in the same authorization tree.

```mermaid
sequenceDiagram
    actor M as Merchant
    actor S as Subscriber
    participant SM as subscription-manager
    participant T as SEP-41 token

    M->>SM: create_plan(token, amount, period, ...)
    SM-->>M: plan_id
    Note right of SM: emits plan_created

    alt subscribe (no trial)
        S->>SM: subscribe(subscriber, plan_id)
        SM->>T: transfer(subscriber, merchant, amount)
        T-->>SM: ok
        SM-->>S: sub_id
        Note right of SM: emits subscribed
    else subscribe_with_approval
        S->>SM: subscribe_with_approval(subscriber, plan_id, allowance, live_until_ledger)
        SM->>T: approve(subscriber, contract, allowance, live_until_ledger)
        T-->>SM: ok
        SM->>T: transfer(subscriber, merchant, amount)
        T-->>SM: ok
        SM-->>S: sub_id
        Note right of SM: emits subscribed
    end
```

## Charge

Permissionless: any keeper (or anyone else) may call `charge` once a
subscription is due. The contract pulls the payment with `transfer_from`
under the allowance the subscriber granted earlier (via `approve`, either
directly or through `subscribe_with_approval`).

```mermaid
sequenceDiagram
    actor K as Keeper (anyone)
    participant SM as subscription-manager
    participant T as SEP-41 token

    K->>SM: charge(sub_id)
    SM->>SM: check is_due (next_charge <= now)
    SM->>T: transfer_from(contract, subscriber, merchant, amount)
    alt payment succeeds
        T-->>SM: ok
        SM->>SM: advance next_charge, charges += 1
        SM-->>K: Ok
        Note right of SM: emits charged
    else payment fails
        T-->>SM: error
        SM-->>K: Err(PaymentFailed)
        Note right of SM: no state change
    end
```

## Cancel

Only the subscriber on the subscription may cancel it, and only with their
own authorization — always allowed, including while the contract is paused.
Cancelling does not touch the token: the subscriber's allowance on the token
contract is unaffected and should be revoked separately (see
[ALLOWANCE_REVOCATION.md](ALLOWANCE_REVOCATION.md)).

```mermaid
sequenceDiagram
    actor S as Subscriber
    participant SM as subscription-manager

    S->>SM: cancel(sub_id)
    SM->>SM: require subscriber auth, status == Active
    SM->>SM: status = Cancelled, ActiveSubs -= 1
    SM-->>S: Ok
    Note right of SM: emits cancelled
    Note over S: allowance on the token contract still exists;<br/>revoke it separately with approve(..., 0, ...)
```

## Pause and resume

Admin-only. Pausing blocks `create_plan`, `subscribe`, `charge`,
`nominate_merchant` and `accept_merchant` — it does not touch the token
contract at all, and `cancel` / `cancel_many` keep working while paused.

```mermaid
sequenceDiagram
    actor A as Admin
    participant SM as subscription-manager

    A->>SM: pause()
    SM->>SM: require admin auth, require not already paused
    SM->>SM: Paused = true
    SM-->>A: Ok

    Note over SM: create_plan, subscribe, charge,<br/>nominate_merchant, accept_merchant now return ContractPaused.<br/>cancel / cancel_many still work.

    A->>SM: unpause()
    SM->>SM: require admin auth, require currently paused
    SM->>SM: Paused = false
    SM-->>A: Ok
```
