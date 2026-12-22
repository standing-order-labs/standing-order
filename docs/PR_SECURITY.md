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
| Workflow approval | CI, including the PR guard, does not run for first-time contributors until a maintainer approves it, after reading the diff |
| Read-only tokens | Workflows default to read-only permissions; fork pull requests get no secrets |
| PR guard (`scripts/pr-guard.mjs`) | Fails on high-risk patterns and warns on sensitive files. The script runs from the default branch, so a pull request cannot weaken it by editing the script. The workflow file does come from the pull request, so review changes to `pr-guard.yml` by hand. It reads the diff and never runs pull request code |
| Malware scan (ClamAV) | Scans the whole repository weekly. It does not run on pull requests |
| Install scripts disabled | CI installs npm packages with `--ignore-scripts` |
| Dependabot and `npm audit` | Weekly updates and audits |
| CodeQL | Scans the TypeScript apps |
| Secret scanning and push protection | Catch committed keys |

## What the guard flags

High severity (fails the check):

- Binaries and archives, including ones renamed to look like another file type, and git submodules
- Downloads or decoded data that are run in a shell
- `eval` and similar when the same file also decodes or downloads data, obfuscator output, code pushed off-screen, and invisible or bidirectional characters
- npm scripts that run on install (`preinstall`, `install`, `postinstall`, `prepare`), and dependencies or lockfile entries that do not come from the npm registry or crates.io
- Workflows that use `pull_request_target`, `write-all` or every secret at once, or that send a secret to a host other than GitHub
- Known data-collection endpoints, mining pools and reads of credential files
- Changes to the guard script or its tests

Medium severity (warning, does not fail): changes to CI, scripts, dependencies and build files, `eval` on its own, child processes, long encoded strings, publish-time npm scripts, dependencies with install scripts, git dependencies in Cargo, and workflows that use secrets or write permissions.

Workspace packages, new dependencies from the registry, new scripts such as `test` or `lint`, and ordinary workflow edits do not fail the check. Markdown is checked only for hidden characters.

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
