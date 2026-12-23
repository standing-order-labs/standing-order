# Allowance, vault and escrow designs

Standing Order uses a token allowance and direct pull model. A subscriber keeps
the tokens in their own account and grants `subscription-manager` a bounded
allowance in the token contract. When a payment is due, `charge` transfers one
fixed plan amount from subscriber to merchant. This page compares that choice
with two common alternatives without claiming that one model fits every product.

## Comparison

| Design | Custody | Subscriber experience | Failure modes | Keeper needs |
| --- | --- | --- | --- | --- |
| Allowance-based pull | Subscriber retains custody; the subscription contract never holds a balance. | One approval can cover a finite number of future charges. The subscriber can cancel and separately revoke the allowance. | Charge can fail because balance or allowance is insufficient or expired. A paused or inactive plan blocks charging. Cancelling does not itself revoke the token allowance. | A keeper submits `charge` when `is_due` is true. Anyone may submit it; the keeper needs a funded transaction account, not subscriber keys. |
| Vault | Funds are deposited into a contract-controlled balance before they are paid. | The subscriber funds the vault up front and may need to manage deposits or withdrawals. | Deposited funds are exposed to vault accounting, authorization, upgrade and withdrawal bugs. An empty vault cannot pay. | A keeper triggers a payment from the vault. The keeper still needs fees and must handle due schedules and failed calls. |
| Escrow | Funds are locked under explicit release, refund or dispute conditions. | The subscriber commits funds earlier and accepts the escrow's release rules. This can be useful when a third party must arbitrate delivery. | Funds can be locked by an unmet condition, dispute or timeout. The escrow needs carefully specified cancellation, refund and administrator powers. | A keeper advances eligible states or submits release/refund calls. It must understand more state transitions and recovery paths. |

The custody distinction is the main trade-off. Allowances reduce the amount of
capital locked in application state, but the token contract remains an important
dependency and allowance hygiene matters after cancellation. Vaults and escrows
can provide stronger application-level guarantees for pre-funded or conditional
flows, while introducing custody and state-management responsibilities.

## Why this project chose allowances

The accepted design decision is recorded in
[`adr/0001-allowance-based-pull-model.md`](adr/0001-allowance-based-pull-model.md).
The contract fixes destination, amount and timing in the subscription record,
limits each `charge` to one due period, and never accepts a caller-supplied
recipient or amount. `cancel` remains available while paused so a subscriber can
stop future charges. These controls address the recurring-payment use case
without requiring the contract to hold a balance.

This choice does not eliminate all risk. Subscribers must inspect the token,
contract, amount, period and allowance before signing. Wallets and applications
should revoke unused allowances after cancellation, as described in
[`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md), and should surface failed
charges rather than implying that a payment was completed.

## Selection questions

Choose the model based on the payment relationship and failure handling you need:

1. Must funds remain in the subscriber's account until each payment? An allowance
   is a natural fit.
2. Must a balance be pre-funded and paid by application rules? Consider a vault,
   with explicit withdrawal and upgrade controls.
3. Must funds wait for delivery, dispute resolution or a deadline? Escrow may be
   appropriate, with clear refund and arbitration authority.
4. Who can trigger progress, who pays transaction fees, and what happens after
   missed periods? Document those answers before selecting an implementation.

No design is a substitute for reviewing the token contract, authorization paths,
pause behavior, storage expiry and operational recovery procedures.
