# Security policy

## Status

Standing Order is **pre-audit and testnet only**. Please do not use it with real funds.

## Supported versions

| Version | Supported |
| ------- | --------- |
| Latest `0.3.x` (testnet) | Yes |
| Older releases | No |

## Reporting a vulnerability

Please report vulnerabilities **privately**, not as public issues:

- Use [GitHub's private advisory form](https://github.com/standing-order-labs/standing-order/security/advisories/new).

Please include:

- the affected contract function or file and the commit or version,
- steps to reproduce (a failing test is ideal),
- the impact you expect, for example fund loss, denial of service or bypassed authorization.

## What to expect

- We aim to acknowledge reports within 5 business days.
- We will keep you updated on the fix and ask before publishing details.
- We credit reporters in the changelog unless you prefer to stay anonymous.

## Scope

In scope: the `subscription-manager` contract and the keeper in `apps/keeper`.
Out of scope: third-party token contracts, wallets, and issues that only affect local development setups.

Known open risks are listed in `docs/THREAT_MODEL.md`.
