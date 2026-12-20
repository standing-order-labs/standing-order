# @standing-order/sdk

TypeScript SDK for interacting with the Standing Order Soroban contracts.

## Development

- `npm run build` — compile `src/` to `dist/` with `tsc`.
- `npm test` — run unit tests (`node --test`).
- `npm run docs` — generate an API reference from the exported types/functions
  with [TypeDoc](https://typedoc.org/) into `docs/api/`.
- `npm run pack:release` — build and pack a release tarball (no publish).
- `npm run check:bindings` — verify `src/generated/bindings.ts` is up to date
  with the contract spec (used by CI).
