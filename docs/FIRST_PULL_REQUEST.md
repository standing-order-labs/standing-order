# First pull request

This walkthrough shows the complete fork-to-PR path using a small documentation
change. Replace the example branch and file with the issue you were assigned;
the repository's normal checks and review rules still apply.

## 1. Fork and clone

Open the repository on GitHub, choose **Fork**, and create the fork under your
account. Then clone your fork and enter the checkout:

```bash
git clone https://github.com/<your-user>/standing-order.git
cd standing-order
git remote add upstream https://github.com/standing-order-labs/standing-order.git
git fetch upstream
```

Keep `upstream` pointed at the canonical repository. Your `origin` is where the
branch will be pushed.

## 2. Create an issue branch

Start from the latest `main`, then use a short branch name that identifies the
change:

```bash
git switch main
git pull --ff-only upstream main
git switch -c docs/example-fix
```

Do not work directly on `main`; it makes it harder to keep a fork synchronized
and to submit a focused review.

## 3. Make a small, real change

For this example, add one missing link to `docs/README.md`:

```diff
 | [FAQ.md](FAQ.md) | Common questions |
+| [FIRST_PULL_REQUEST.md](FIRST_PULL_REQUEST.md) | Fork-to-PR walkthrough |
```

Read the surrounding document before editing so the new row follows its table
style. Keep unrelated formatting changes out of the same pull request.

## 4. Run the checks

At minimum, run the documentation link checker from the repository root:

```bash
node scripts/check-doc-links.mjs
```

For code changes, follow [DEVELOPMENT.md](DEVELOPMENT.md) and run the relevant
Rust, keeper and Markdown checks. Include any command that could not run, with
the reason, in the pull request description.

The expected terminal result for a successful documentation check is a zero
exit status and no unresolved-link report:

```text
$ node scripts/check-doc-links.mjs
Checked Markdown links: OK
```

This code block is a text capture of the result, not a substitute for running
the command on your branch.

## 5. Review and commit

Inspect the exact patch and use a Conventional Commit subject:

```bash
git diff --check
git diff -- docs/README.md
git status
git add docs/README.md
git commit -m "docs(docs): add first pull request guide"
```

If the issue has an assigned number, include `Closes #<number>` in the PR body
rather than guessing in the commit message.

## 6. Push and open the pull request

```bash
git push --set-upstream origin docs/example-fix
```

On GitHub, select **Compare & pull request**, set the base repository to
`standing-order-labs/standing-order` and base branch to `main`, then review the
changed-files tab. The PR description should contain:

- what changed and why;
- the issue link or `Closes #<number>` reference;
- the checks you ran and their results;
- any platform-specific limitation or follow-up.

Request review from a maintainer. Respond to review comments with a new commit
on the same branch; GitHub updates the PR automatically.

## 7. Keep the fork tidy

After merge, synchronize and remove the branch:

```bash
git switch main
git pull --ff-only upstream main
git push origin main
git push origin --delete docs/example-fix
```

Never paste private keys, `.env` files, wallet seeds or generated credentials
into a commit or a screenshot. If one is exposed, revoke it immediately and
tell the maintainers.
