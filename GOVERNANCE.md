# Governance

Standing Order is a small project with a simple process. It will grow as the project does.

## How decisions are made

- **Everyday changes** (bug fixes, tests, docs) are decided in pull request review. A maintainer approval and passing CI are enough.
- **Significant changes** (new contract functions, changes to authorization, storage layout or the admin surface) need an issue first. If the change settles a design question, it also gets an [architecture decision record](docs/adr/README.md).
- **Security-sensitive changes** must update [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) when they change what the contract protects or assumes.
- Disagreements are resolved by discussion on the issue or pull request. If there is no consensus, the maintainers decide and record the reason.

## Contributions and licensing

All contributions are licensed under the [Apache License 2.0](LICENSE), the same as the project. Do not submit code you do not have the right to share.

## Releases

Maintainers cut releases as described in [docs/RELEASING.md](docs/RELEASING.md). Releases are tagged, documented in the changelog and, for the contract, recorded with their deployed contract id and WASM hash.

## Conduct and security

Everyone follows the [Code of Conduct](CODE_OF_CONDUCT.md). Vulnerabilities are reported privately as described in [SECURITY.md](SECURITY.md).

## Changing this document

Open a pull request. Governance changes need approval from every maintainer.
