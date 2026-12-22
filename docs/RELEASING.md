# Releasing

Releases are cut by a maintainer. Every release updates the contract version, the changelog, the deployment record and the git tag.

## Steps

1. **Bump versions.** Change the workspace version in `Cargo.toml` and the number returned by `version()` in `contracts/subscription-manager/src/lib.rs`. Keep them in step with the pinned `version_is_pinned_to_release` test in `contracts/subscription-manager/src/test.rs`.
2. **Update `CHANGELOG.md`** with a section for the release that links merged pull requests.
3. **Run the checks** from `docs/DEVELOPMENT.md` and wait for CI to pass on the release pull request.
4. **Merge** the release pull request into `main`.
5. **Tag** the merge commit:

   ```bash
   git switch main && git pull
   git tag -a vX.Y.Z -m "vX.Y.Z: <summary>"
   git push origin vX.Y.Z
   ```

6. **Build and deploy** to testnet:

   ```bash
   ./scripts/build.sh subscription-manager
   ./scripts/deploy.sh subscription-manager testnet deployer
   ```

7. **Allow the payment token.** The constructor sets the admin during deployment, so there is no separate initialization step. Allow the payment token with `allow_token`. Run `./scripts/testnet-setup.sh <contract-id> <source-account>`, or use the exact commands in `docs/deployments/testnet.md`.
8. **Record the deployment** in `docs/deployments/testnet.md`: contract ID, WASM hash and date. Update every other place that names the contract ID.
9. **Publish the GitHub release** from the tag and paste the changelog section.

## Rules

- Never reuse or move a published tag.
- Never commit secret keys or `.env` files.
- A deployed contract whose version or hash does not match the tagged code must be redeployed, not documented as-is.

## Verify the deployment

After deploying the released artifact, run `./scripts/verify-deployment.sh <contract-id> subscription_manager.optimized.wasm testnet` and record the result. See `docs/VERIFYING_DEPLOYMENTS.md`.
