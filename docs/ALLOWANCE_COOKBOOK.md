# Allowance cookbook: how much to approve, and until when

Subscribing asks for two numbers that are easy to get wrong: the token `allowance` and
`live_until_ledger`, the ledger at which that allowance expires. This page shows how to size both.
For the calls themselves see [`INTEGRATION.md`](INTEGRATION.md); for the function reference see
[`API.md`](API.md).

The short version: approve enough for the number of future charges you want to pre-authorize, and
set the expiry past the last of those charges, plus a safety margin.

## What the allowance does and does not cover

Without a free trial, `subscribe` pays the first period immediately and directly to the merchant.
That payment does not come out of the allowance. Every later period is pulled by `charge`, which
calls the token's `transfer_from` for exactly the plan's `amount`, so each successful charge
consumes exactly `amount` of allowance.

So in this page **N is the number of future `charge` pulls** you want one approval to cover, not
the total number of periods including the first. If you want T periods in total on a plan with no
trial, then `N = T - 1`: the first period is paid at subscribe time and the remaining `T - 1` are
pulled later.

With a free trial nothing is paid at subscribe time and the first payment is also pulled by
`charge`, when the trial ends. Count that first post-trial payment in N.

An allowance is permission to pull, not a deposit: the contract never holds subscriber funds, and
the subscriber's balance still has to cover each charge when it runs. If the balance or the
remaining allowance is too low, or the allowance has expired, `charge` returns `PaymentFailed`,
nothing changes, and the subscription stays due so a later charge can succeed once funds or
allowance are available (see [`FAQ.md`](FAQ.md)).

## The two formulas

A plan is defined by `amount` (in the token's smallest unit) and `period` (in seconds). Both come
from the plan, for example via `get_plan(plan_id)`.

### Amount

```text
allowance = N * amount
```

That is the whole calculation. There is no discount for approving more periods at once, and a
leftover smaller than `amount` cannot fund a charge: an allowance covers
`floor(allowance / amount)` full charges, and any remainder just sits there unused.

For a token with 7 decimals, one whole token is `10,000,000` smallest units (for native XLM,
stroops), so convert before multiplying:

| Human amount | Smallest units |
| ------------ | -------------- |
| `0.1` token | `1,000,000` |
| `1` token | `10,000,000` |
| `2.5` tokens | `25,000,000` |
| `10` tokens | `100,000,000` |

Approving `10` when you meant 10 tokens approves ten smallest units — `0.000001` token — which
will not cover even one charge on any of the example plans below.

### Expiry ledger

`live_until_ledger` is an absolute ledger sequence, not a duration. Work out how far in the future
the last charge you are covering falls, convert that span to ledgers, add a safety margin, and add
the total to the current ledger:

```text
live_until_ledger = current_ledger
                  + ceil(seconds_until_last_covered_charge / 5)
                  + safety_margin_ledgers
```

On a plan with no trial, approved at subscribe time, the N covered charges fall due one period
apart starting one period after subscribing, so the last one is `N * period` seconds out:

```text
live_until_ledger = current_ledger + ceil(N * period / 5) + safety_margin_ledgers
```

With a trial, the covered charges start when the trial ends, so use
`trial_period + (N - 1) * period` as `seconds_until_last_covered_charge` instead. If you approve
some time before subscribing (the two-call flow in [`INTEGRATION.md`](INTEGRATION.md)), the charges
are anchored to the subscribe time, so add the delay to the span as well, or just use a bigger
margin.

## Ledger-to-time conversion

A Stellar ledger closes about every five seconds (see [`GLOSSARY.md`](GLOSSARY.md)). That is an
average, not a promise, which is why the expiry formula carries a margin. At five seconds per
ledger:

| Span | Seconds | Ledgers |
| ---- | ------- | -------- |
| 1 hour | `3,600` | `720` |
| 1 day | `86,400` | `17,280` |
| 7 days | `604,800` | `120,960` |
| 30 days | `2,592,000` | `518,400` |
| 365 days | `31,536,000` | `6,307,200` |

To convert a span to ledgers, divide its seconds by 5 and round up. To convert ledgers back to an
approximate span, multiply by 5 seconds: `17,280` ledgers is about a day, and `120,960` ledgers is
about a week.

The SDK's `computeAllowance` helper (see the
[SDK README](../packages/sdk/README.md#subscribe-with-an-allowance)) uses exactly this conversion,
with a default safety margin of `17,280` ledgers — about one day — so the allowance stays valid if
ledgers close faster than average or a keeper lands the last charge late. Use at least that much
margin unless you have a reason not to; a charge that arrives after the expiry fails with
`PaymentFailed` even if allowance amount remains.

Note that `period` is a fixed number of seconds, not a calendar unit. The "monthly" plan below has
a period of `2,592,000` seconds (30 days), the same convention as the other guides, so its charges
drift against calendar months. The shortest period a plan may have is `3,600` seconds (one hour),
which is the hourly example below.

## Worked examples

All three examples use a 7-decimal token, no trial, approval at subscribe time, and the SDK's
default margin of `17,280` ledgers.

| Plan | `amount` | `period` | N future charges | `allowance` | Ledgers to add to current |
| ---- | -------- | -------- | ---------------- | ----------- | ------------------------- |
| Monthly (30 days) | `100,000,000` (10 tokens) | `2,592,000` | 5 | `500,000,000` (50 tokens) | `2,609,280` |
| Weekly (7 days) | `25,000,000` (2.5 tokens) | `604,800` | 8 | `200,000,000` (20 tokens) | `984,960` |
| Hourly | `1,000,000` (0.1 token) | `3,600` | 24 | `24,000,000` (2.4 tokens) | `34,560` |

### Monthly: 10 tokens every 30 days, 5 future charges

```text
amount    = 10 * 10,000,000 = 100,000,000
allowance = 5 * 100,000,000 = 500,000,000          (50 tokens)

period    = 30 * 24 * 3,600 = 2,592,000 seconds
ledgers   = 5 * 2,592,000 / 5 = 2,592,000          (518,400 per period)
expiry    = current_ledger + 2,592,000 + 17,280
          = current_ledger + 2,609,280
```

Together with the first period paid at subscribe time, that is 6 periods and 60 tokens in total:
10 paid directly, 50 pulled from the allowance over the following five charges.

### Weekly: 2.5 tokens every 7 days, 8 future charges

```text
amount    = 2.5 * 10,000,000 = 25,000,000
allowance = 8 * 25,000,000 = 200,000,000           (20 tokens)

period    = 7 * 24 * 3,600 = 604,800 seconds
ledgers   = 8 * 604,800 / 5 = 967,680              (120,960 per period)
expiry    = current_ledger + 967,680 + 17,280
          = current_ledger + 984,960
```

With the first period paid at subscribe time, that is 9 periods and 22.5 tokens in total: 2.5
paid directly, 20 pulled from the allowance.

Checking an existing allowance works the same way in reverse. On this plan an allowance of
`75,000,000` covers exactly `75,000,000 / 25,000,000 = 3` charges, while `74,999,999` covers only
2 full charges, with `24,999,999` left over — one smallest unit short of a third.

### Hourly: 0.1 token every hour, 24 future charges

```text
amount    = 0.1 * 10,000,000 = 1,000,000
allowance = 24 * 1,000,000 = 24,000,000            (2.4 tokens)

period    = 3,600 seconds
ledgers   = 24 * 3,600 / 5 = 17,280                (720 per period)
expiry    = current_ledger + 17,280 + 17,280
          = current_ledger + 34,560
```

With the first period paid at subscribe time, that is 25 periods and 2.5 tokens in total: 0.1
paid directly, 2.4 pulled from the allowance. Note the margin is as large as the covered span
here — about a day of margin on a day of hourly charges. That is harmless, but for short periods
it is worth deciding deliberately how much slack you want rather than copying the default blindly.

## Covering a long stretch: the expiry cap

The amount formula scales to any N, but the expiry does not. The SDK caps the expiry at
`MAX_ALLOWANCE_LEDGERS = 3,000,000` ledgers past the current ledger, because token contracts
reject an expiry beyond the network's maximum entry TTL (about 180 days on mainnet).
`3,000,000` ledgers at five seconds each is `15,000,000` seconds, about 173.6 days, and
`computeAllowance` reports `capped: true` when it applies the cap.

For example, covering 12 future charges on the monthly plan above needs an allowance of
`12 * 100,000,000 = 1,200,000,000` (120 tokens) and an uncapped expiry span of
`12 * 518,400 + 17,280 = 6,238,080` ledgers. That is more than double the cap, so one approval
cannot stay live for all twelve charges: the expiry has to be re-approved before it lapses,
roughly every 173 days at the latest, for the charges still to come. Size the amount for the
charges you are comfortable pre-authorizing, but plan on renewing the approval — amount and
expiry together — before either runs out.

## More than one subscription

All of a subscriber's active subscriptions on the same contract paid in the same token draw from
one shared allowance (see [`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md)). If you hold
several, size the allowance for the sum of what they will pull,
`N1 * amount1 + N2 * amount2 + ...`, and set the expiry past the last charge among them. A second
approval for a new subscription should be sized for everything it needs to cover, not just the new
plan. Subscriptions paid in different tokens each use their own token's allowance.

## Checklist

- Read `amount` and `period` from the plan; do not retype them from the plan's marketing name.
- Decide N, the number of future `charge` pulls to pre-authorize, remembering the first period is
  paid separately (or, with a trial, that the first pull happens when the trial ends).
- `allowance = N * amount`, in the token's smallest unit.
- `live_until_ledger = current_ledger + ceil(seconds_until_last_covered_charge / 5) + margin`,
  with a margin of at least `17,280` ledgers (about a day) unless you mean otherwise.
- Check the span against the `3,000,000`-ledger cap and diary a re-approval if it exceeds it.
- Keep enough balance in the account for each charge; the allowance does not reserve funds.
- When you cancel and no other active subscription needs the allowance, revoke it — see
  [`ALLOWANCE_REVOCATION.md`](ALLOWANCE_REVOCATION.md).
