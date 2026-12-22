# Resource usage baseline

Soroban charges fees based on metered resource usage (CPU instructions, memory, ledger reads and writes). A contract that gets noticeably more expensive as its own state grows can become unusable even without any protocol change. This document tracks measured CPU and memory usage for the three most common calls — `subscribe`, `charge` and `cancel` — with a small amount of state and with 100 existing subscriptions on the plan, as a baseline and an early warning.

## Status

**The table below has not been filled in from a real test run.** The tests that produce these numbers (`contracts/subscription-manager/src/test.rs`, `resource_usage` module) exist and are structurally complete, but they have never actually been executed in the environment this document was written in. Every cell says "pending" instead of carrying an invented number. Do not treat "pending" as zero or as "passes trivially" — it means "unmeasured."

## How to reproduce

From the repository root:

```sh
cargo test --package subscription-manager resource_usage -- --nocapture
```

Each test prints a line like:

```text
subscribe (small state): 1234567 instructions, 234567 mem_bytes
```

Copy those numbers into the table below, and update the `UNVERIFIED_CEILING_INSTRUCTIONS` / `UNVERIFIED_CEILING_MEM_BYTES` constants at the top of the `resource_usage` module in `test.rs` to the real measured value for the most expensive case, plus documented headroom (for example, +25%) so the test keeps failing if a future change makes one of these calls meaningfully more expensive, without being so tight that routine variance between SDK versions makes it flaky.

## Measured usage

| Call | State | CPU instructions | Memory (bytes) |
| ---- | ----- | ----------------: | ---------------: |
| `subscribe` | small (no other subscriptions on the plan) | pending | pending |
| `subscribe` | 100 existing subscriptions on the plan | pending | pending |
| `charge` | small (no other subscriptions on the plan) | pending | pending |
| `charge` | 100 existing subscriptions on the plan | pending | pending |
| `cancel` | small (no other subscriptions on the plan) | pending | pending |
| `cancel` | 100 existing subscriptions on the plan | pending | pending |

## A note on what "100 existing subscriptions" actually measures here

The 100 extra subscriptions created for the "100 existing subscriptions" variants belong to 100 distinct subscribers, not the one whose `subscribe`/`charge`/`cancel` call is being measured. None of `subscribe`, `charge` or `cancel` scans a list sized by how many *other* subscriptions exist on a plan — each operates on storage keyed directly by subscription or plan id, and the only list each subscriber has (`SubscriptionsOf`) only grows with *that subscriber's own* subscriptions. So these two variants per call are expected to come back close to identical; a large divergence between them would itself be a signal that something unexpected is scanning plan-wide state, which is worth watching for once real numbers exist. A function whose cost *does* scale with the number of subscriptions on a plan, such as `list_subscriptions`/`list_plans` for an address with many entries, is out of scope for this document, which only covers `subscribe`, `charge` and `cancel`.
