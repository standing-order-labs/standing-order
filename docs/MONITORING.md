# Monitoring a deployment with contract events

Events are the least expensive way to observe plans, subscriptions and admin
actions without building a full indexer. Query the Soroban RPC `getEvents`
method using the deployed contract ID from the [deployment record](deployments/testnet.md).
The following example starts at a known ledger and asks for contract events:

```bash
export RPC_URL=https://soroban-testnet.stellar.org
export CONTRACT_ID=CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4
export START_LEDGER=<RECENT_LEDGER> # must be inside the RPC retention window

curl -sS "$RPC_URL" \
  -H 'Content-Type: application/json' \
  --data "$(jq -n --arg id "$CONTRACT_ID" --argjson start "$START_LEDGER" \
    '{jsonrpc:"2.0",id:1,method:"getEvents",params:{startLedger:$start,
      filters:[{type:"contract",contractIds:[$id]}],limit:100}}')" \
  | jq '.result.events[] | {ledger:.ledger, contract:.contractId, topics:.topic, data:.value}'
```

Persist the cursor as the last returned ledger (and event index, if your RPC
client exposes one). On restart, replay the last small window and de-duplicate
by the event's transaction hash plus event index. RPC retention is finite, so
an operator who falls behind should record the gap and reconcile from a trusted
archive or transaction history rather than assuming there were no events.

## Events worth watching

- **Charge failures:** `Charged` events confirm successful token transfers. A
  due subscription with no corresponding `Charged` event needs investigation;
  inspect the transaction result for `PaymentFailed`, allowance expiry or an
  insufficient balance.
- **Pause:** this release exposes `is_paused` as a view and does not emit a
  pause event. Poll the view and alert when it changes to `true`; a future
  event should be added to the schema before relying on event-only monitoring.
- **Admin transfer:** `nominate_admin` and `accept_admin` also have no typed
  events. Poll `get_admin` and alert on an unexpected value. This is
  deliberate documentation of the current interface, not an invented event.
- **Plan and subscription lifecycle:** alert on unexpected `PlanDeactivated`,
  `Cancelled`, `TokenAllowed` or `TokenDisallowed` events and reconcile their
  IDs with `get_plan` / `get_subscription`.

## Operational checks

At least once per polling cycle, record RPC health, the last ledger cursor, the
number of events returned and the age of the oldest unprocessed cursor. Alert
when the cursor stops advancing, the RPC returns an error, or a known due
subscription repeatedly lacks a successful `Charged` event. Keep the contract
ID and network passphrase in the alert labels so testnet data cannot be
mistaken for production data.

The event field order and topic semantics are maintained in
[`EVENT_SCHEMA.md`](EVENT_SCHEMA.md). Do not parse human-readable CLI output in
an automated monitor; decode the JSON-RPC/XDR response and validate the
contract address first.
