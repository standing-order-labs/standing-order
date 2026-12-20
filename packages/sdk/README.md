# @standing-order/sdk

Read-only client for the Standing Order Soroban contract over the Soroban RPC.

## Build

```sh
npm run build -w packages/sdk
```

Produces both module formats under `dist/`:

- `dist/esm` — ES modules, consumed via the `import` condition
- `dist/cjs` — CommonJS, consumed via the `require` condition (with its own
  `dist/cjs/package.json` marking it `"type": "commonjs"`)

Each format ships its own `.d.ts` type declarations, resolved per-condition
through the `exports` map in `package.json`. No npm lifecycle scripts
(`prepare`/`postinstall`/etc.) are used — build is explicit via `npm run build`.

Verify both entry points resolve:

```sh
node packages/sdk/scripts/verify-esm.mjs   # import
node packages/sdk/scripts/verify-cjs.cjs   # require
```

## Usage

```ts
import { StandingOrderClient } from "@standing-order/sdk";

const client = new StandingOrderClient({
  rpcUrl: "https://soroban-testnet.stellar.org",
  contractId: "C...",
});

const plan = await client.getPlan("plan-1");
```

Wallet connection and transaction signing are out of scope for this package.
