# Issue guidelines

How we write issues, so contributors know what to expect and maintainers stay consistent.

## What makes a good issue

1. **Real impact.** It improves the contract, the tooling, the docs or the developer experience in a way a user would notice.
2. **Context.** It explains why, not only what, and what done looks like.
3. **Right size.** A contributor can finish it in the suggested timeframe. Larger work is split into related issues; trivial work is combined or done directly in a small pull request.
4. **Direction, not handcuffs.** It points to files, edge cases and constraints, and leaves room for judgment.
5. **Clear expectations.** It says how the change is tested and what the pull request must include.

## Template

Every issue has these sections: Description, Requirements and context (acceptance criteria as checkboxes), Suggested execution, Test and commit, Example commit message, Out of scope, Hints, and Guidelines. The Scoped task issue form creates them.

## Complexity

| Label | Typical work | Timeframe |
| ----- | ------------ | --------- |
| `complexity:trivial` | Small, clearly bounded changes with obvious acceptance criteria, such as a focused test or a short guide | About 48 hours |
| `complexity:medium` | A standard feature or fix that touches several files, or a thorough test or documentation set | About 96 hours |
| `complexity:high` | Complex engineering such as an integration, a generated SDK, or a change to the contract's design | Up to a week |

We label honestly. Inflated or underpriced labels make it unfair to contributors.

## What we do not open as issues

Typos, formatting tweaks and cosmetic restyling. Fix these directly in a small pull request, or fold them into a related issue.

## Claiming and finishing

1. Comment on the issue to claim it and wait to be assigned. One claim per person at a time.
2. Fork, branch, implement, and run the checks in [DEVELOPMENT.md](DEVELOPMENT.md).
3. Open a pull request whose description includes `Closes #<issue number>`.
4. A maintainer reviews it using [REVIEW_GUIDELINES.md](REVIEW_GUIDELINES.md). We aim to give a first response within 5 business days.
5. Claims with no activity for two weeks are released so someone else can take the issue.

## Labels

- Area: `contract`, `keeper`, `web`, `docs`, `ci`, `tooling`, `tests`, `security`, `dx`
- Kind: `enhancement`, `bug`
- Status: `help wanted`, `good first issue`
- Size: `complexity:trivial`, `complexity:medium`, `complexity:high`
