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

6. **Wait for the release workflow.** Pushing the tag runs `.github/workflows/release.yml`, which builds the optimized WASM and attaches it, with its SHA-256, to a **draft** GitHub release. If the run fails because of the workflow itself, fix it on `main` and build the same tag again with `gh workflow run release.yml -f tag=vX.Y.Z`. Do not move the tag.
7. **Deploy the released artifact** to testnet. Do not deploy a local rebuild: its bytes can differ from the published file.

   ```bash
   gh release download vX.Y.Z --dir release-artifacts
   (cd release-artifacts && sha256sum -c subscription_manager.optimized.wasm.sha256)
   stellar contract deploy --wasm release-artifacts/subscription_manager.optimized.wasm \
     --source-account deployer --network testnet \
     -- --admin "$(stellar keys address deployer)"
   ```

8. **Allow the payment token.** The constructor sets the admin during deployment, so there is no separate initialization step. Run `./scripts/testnet-setup.sh <contract-id> <source-account>`, or use the exact commands in `docs/deployments/testnet.md`.
9. **Verify the deployment** and record the result. See `docs/VERIFYING_DEPLOYMENTS.md`.

   ```bash
   ./scripts/verify-deployment.sh <contract-id> release-artifacts/subscription_manager.optimized.wasm testnet
   ```

10. **Record the deployment** in `docs/deployments/testnet.md`: contract ID, WASM hash and date. Update every other place that names the contract ID, and regenerate the SDK bindings with `./scripts/generate-bindings.sh`.
11. **Publish the GitHub release.** Paste the changelog section into the draft's notes and publish it. Publishing starts `.github/workflows/sdk-release-tarball.yml`, which attaches the SDK package built from the tag.

## Rules

- Never reuse or move a published tag.
- Never commit secret keys or `.env` files.
- A deployed contract whose version or hash does not match the tagged code must be redeployed, not documented as-is.
