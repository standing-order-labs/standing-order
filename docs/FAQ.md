# Frequently Asked Questions

Short, factual answers about how the `subscription-manager` contract behaves today (v0.2.0). Each answer is confirmed against [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) and the contract source in [`contracts/subscription-manager/src/lib.rs`](../contracts/subscription-manager/src/lib.rs). This page documents the current contract, not planned roadmap work.

---

## Who pays the transaction fees?

The account that submits each Stellar transaction pays the network fee for that transaction. The `subscription-manager` contract has no fee mechanism and takes no cut: every payment moves the plan's `amount` directly from the subscriber to the merchant via the plan's SEP-41 token.

In practice:

- On `subscribe`, the subscriber submits and pays the fee.
- On `charge`, whoever calls it (a keeper bot, the merchant, or the subscriber) submits and pays the fee.
- On `cancel`, the subscriber submits and pays the fee.

The merchant never pays a fee unless they are the one submitting the transaction.
