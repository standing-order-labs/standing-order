# Architecture decision records

Short records of design decisions: what we chose, why, and what it costs. New decisions get the next number. Superseded records stay in place and are marked as such.

| ADR | Decision | Status |
| --- | -------- | ------ |
| [0001](0001-allowance-based-pull-model.md) | Pull payments through token allowances | Accepted |
| [0002](0002-single-shared-contract.md) | One shared contract for all merchants | Accepted |
| [0003](0003-permissionless-charge.md) | Anyone may trigger `charge` | Accepted |
| [0004](0004-skip-missed-periods.md) | Skip missed periods instead of back-billing | Accepted |
| [0005](0005-first-period-on-subscribe.md) | Pay the first period at `subscribe` | Accepted |
| [0006](0006-minimal-admin-and-pause.md) | A minimal admin that cannot touch funds | Accepted |
| [0007](0007-token-allow-list.md) | Default-deny token allow-list | Accepted |
| [0008](0008-monorepo-layout.md) | Monorepo layout | Accepted |
| [0009](0009-two-step-plan-transfer.md) | Two-step transfer of plan ownership | Accepted |
| [0010](0010-reject-self-subscription.md) | Reject merchant self-subscription | Accepted |
| [0011](0011-event-driven-keeper-index.md) | Event-driven keeper index | Accepted |
