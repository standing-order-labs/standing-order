# Pull request security

How we protect the repository and its maintainers from malicious or careless pull requests.

## What we defend against

- Malicious dependencies and install scripts that run on `npm install`
- Changed workflows or build scripts that run in CI
- Code that steals keys when a maintainer runs it locally
- Committed binaries, archives and executables
- Hidden Unicode characters that make code read differently from how it runs

## Layers

| Layer | What it does |
| ----- | ------------ |
| Workflow approval | CI does not run for outside contributors until a maintainer approves it, after reading the diff |
| Read-only tokens | Workflows default to read-only permissions; fork pull requests get no secrets |
| PR guard (`scripts/pr-guard.mjs`) | Fails on high-risk patterns and warns on sensitive files. It runs from the base branch, so a pull request cannot weaken it |
| Malware scan (ClamAV) | Scans changed files on pull requests and the whole repository weekly |
| Install scripts disabled | CI installs npm packages with `--ignore-scripts` |
| Dependency review | Blocks pull requests that add dependencies with known vulnerabilities |
| Dependabot and `npm audit` | Weekly updates and audits |
| CodeQL | Scans the TypeScript apps |
| Secret scanning and push protection | Catch committed keys |

## What the guard flags

High severity (fails the check): binaries and archives, hidden bidirectional characters, piping downloads into a shell, known data-collection endpoints, mining pools, reading credential files, npm lifecycle scripts, dependencies from git or tarball URLs, non-registry lockfile entries, and risky workflow settings such as `pull_request_target`.

Medium severity (warning): changes to CI, scripts, dependencies and build files, `eval`, child processes, long encoded strings, git dependencies in Cargo, and workflows that use secrets.

Pull requests from maintainers get warnings instead of failures. If the guard flags something legitimate in your pull request, explain it in a comment and a maintainer will review it by hand.

## What these checks do not do

They are heuristics and signature scans. They will miss novel or well-hidden malicious code, and they cannot judge whether a change is correct. Review is the real defense.

## Reviewing untrusted pull requests

- Read the diff on GitHub first, especially workflows, scripts, manifests and lockfiles.
- Do not run an unreviewed pull request's code, tests or `npm install` on your everyday machine. Use a throwaway environment such as a Codespace or a disposable VM with no keys in it.
- Install with `npm ci --ignore-scripts` when you must run something locally.
- Be suspicious of `build.rs`, Cargo `[patch]` sections, `.cargo/config*`, new binaries and sudden new dependencies.
- Approve workflow runs for first-time contributors only after reading the diff.

## If something bad is merged

1. Revoke and rotate any key that could have been exposed, including keeper accounts.
2. Revert the change and, if a release was affected, publish a corrected release. Never move a published tag.
3. Report it through a private security advisory and note the incident in the changelog.
