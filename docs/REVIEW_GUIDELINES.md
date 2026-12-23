# Review guidelines

What reviewers check, so contributors know what to expect before they open a pull request.

## Every pull request

- It links an issue and stays within that issue's scope.
- CI is green: formatting, clippy with warnings denied, tests and builds.
- New behavior has tests, including failure cases.
- Docs are updated when behavior, errors, events or setup steps change.
- The description explains what changed and why, in the author's own words.

## Contract changes

- **Authorization.** Every state-changing function authorizes the right address, and the check happens before any state change or token call.
- **Pause behavior.** `create_plan`, `subscribe` and `charge` respect the pause switch. `cancel` must keep working while paused.
- **Arithmetic.** No unchecked arithmetic on amounts, periods or timestamps.
- **Storage.** New entries extend their TTL and the key, value type, storage class and TTL behavior are documented and kept in sync in [STORAGE.md](STORAGE.md).
- **Events and errors.** New events are listed in [EVENT_SCHEMA.md](EVENT_SCHEMA.md); new error codes are added to `errors.rs` and the documentation.
- **Tokens.** The change does not assume a token behaves well; see [THREAT_MODEL.md](THREAT_MODEL.md).
- **Interface changes.** A changed or removed public function is called out as breaking and noted in the changelog.

## Keeper and web changes

- No secrets in code, logs or committed environment files.
- Failures are handled and logged without crashing the loop.
- `npm run typecheck` passes in the changed package.

## Documentation changes

- Claims match the code. When the docs and the code disagree, the code wins and the docs need fixing.
- Relative links resolve (`npm run docs:links`).

## Giving and receiving feedback

- Review the change, not the person. Say what is wrong and, where possible, how to fix it.
- Mark optional suggestions as such so authors know what blocks the merge.
- Authors can push back with reasons. Reviewers re-check when the author responds.
- A pull request with no activity for two weeks may be closed so the issue can go to someone else.

## Reviewing untrusted pull requests

- Read workflow, script, manifest and lockfile changes line by line before approving CI runs.
- Do not run an unreviewed pull request on your everyday machine; use a disposable environment. See `docs/PR_SECURITY.md`.
- A failing PR guard check needs a maintainer decision, not a re-run.
