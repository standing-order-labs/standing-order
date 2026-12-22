# @standing-order/sdk

Typed TypeScript client for the Standing Order `subscription-manager`
contract. Call the contract from Node or the browser without building Soroban
transactions by hand.

The client in [`src/generated/`](src/generated/index.ts) is generated with
the Stellar CLI from the contract deployed on testnet (id from
[`docs/deployments/testnet.md`](../../docs/deployments/testnet.md)). Don't edit
it; regenerate it. Hand-written helpers live in [`src/index.ts`](src/index.ts).

## Install and build

From the repository root:

```sh
npm install
npm run build -w packages/sdk
```

## Create a plan and subscribe on testnet

You need two testnet accounts with some XLM, one for the merchant and one for
the subscriber. Fund new accounts with
[Friendbot](https://developers.stellar.org/docs/learn/fundamentals/networks#friendbot).
Keep their secret keys in environment variables and never commit them.

```ts
import { Asset, Keypair, TESTNET, testnetClient } from "@standing-order/sdk";

const merchant = Keypair.fromSecret(process.env.MERCHANT_SECRET!);
const subscriber = Keypair.fromSecret(process.env.SUBSCRIBER_SECRET!);

// Plans can only use allow-listed tokens; native XLM is allowed on testnet.
const xlm = Asset.native().contractId(TESTNET.networkPassphrase);

// The merchant creates a plan: 1 XLM (10,000,000 stroops) every hour.
const asMerchant = testnetClient({ keypair: merchant });
const createTx = await asMerchant.create_plan({
  merchant: merchant.publicKey(),
  token: xlm,
  amount: 10_000_000n,
  period: 3_600n,
});
const planId = (await createTx.signAndSend()).result.unwrap();

// The subscriber subscribes; the first period is paid immediately.
const asSubscriber = testnetClient({ keypair: subscriber });
const subscribeTx = await asSubscriber.subscribe({
  subscriber: subscriber.publicKey(),
  plan_id: planId,
});
const subId = (await subscribeTx.signAndSend()).result.unwrap();

// Reads are simulated: no signature, no fee.
const sub = (await asSubscriber.get_subscription({ sub_id: subId })).result.unwrap();
console.log(sub.status.tag, sub.charges, sub.next_charge);
```

The same code is in
[`examples/testnet-quickstart.mjs`](examples/testnet-quickstart.mjs):

```sh
npm run build -w packages/sdk
MERCHANT_SECRET=S... SUBSCRIBER_SECRET=S... npm run example:testnet -w packages/sdk
```

Output from a run on testnet:

```text
plan 1 created by GBMYGBDZWXF7MIMUC7G65RZZDKGDI2YWQY234A6V6EKUI3V2CDY2G3ER
subscription 1 created for GA6IJUFTFXQMVC3O6WI6OQIG2ESTFJRE3YLN2JDVTV6VJKMTRW3RKRFK
{
  plan_id: 1n,
  status: 'Active',
  charges: 1,
  next_charge: '2026-12-21T00:43:26.000Z',
  is_due: false
}
```

Later periods are pulled with `transfer_from`, so before the next charge the
subscriber must approve the contract to spend the token (the token's
`approve`). See [ALLOWANCE_REVOCATION.md](../../docs/ALLOWANCE_REVOCATION.md)
for revoking that allowance after cancelling.

### Subscribe with an allowance

`prepareSubscribe` builds both steps: the token `approve` for the contract,
then `subscribe`. The allowance is the plan amount times `periods` (the first
period included). Its expiry ledger is the current ledger plus the ledgers
those periods span at 5 s per ledger, plus a safety margin of
`DEFAULT_SAFETY_MARGIN_LEDGERS` (17,280 ledgers, about a day) so a late
keeper charge still fits. It is capped at `MAX_ALLOWANCE_LEDGERS` (3,000,000,
under the network's maximum entry TTL); `allowance.capped` says when that
happened, and the subscriber then has to re-approve before it lapses.

```ts
import { prepareSubscribe, testnetClient } from "@standing-order/sdk";

const prepared = await prepareSubscribe({
  client: testnetClient({ keypair: subscriber }),
  subscriber: subscriber.publicKey(),
  planId: 1n,
  periods: 12,
});
console.log(prepared.allowance); // { amount, expirationLedger, capped }
const subId = await prepared.signAndSend(); // approve, then subscribe
```

To sign the steps yourself (for example with a browser wallet), send
`prepared.steps[0]` (approve) first, then call `prepared.steps[1].simulate()`
and send it: `subscribe` is left unsimulated because it fails until the
allowance exists. `computeAllowance` exposes the same arithmetic without any
network calls. When the bindings include the contract's combined
`subscribe_with_approval`, `prepareSubscribe` can return it as a single step;
code that walks `steps` keeps working.

### Errors

`toNamedError` turns a contract failure into a `StandingOrderError` with the
variant name and code from
[`errors.rs`](../../contracts/subscription-manager/src/errors.rs). It accepts
a thrown simulation or submission error (`Error(Contract, #7)`), the value of
`result.unwrapErr()`, or a bare code. Anything else, such as a network error
or an unknown code, is returned unchanged.

```ts
import { isContractError, toNamedError } from "@standing-order/sdk";

try {
  await (await client.charge({ sub_id: 1n })).signAndSend();
} catch (err) {
  const e = toNamedError(err);
  if (isContractError(e, "NotDue")) console.log("not due yet");
  else throw e;
}
```

`ContractErrorCode` holds the full name → code table. It is written by hand
because the generated `Errors` table only knows the codes of the deployed
contract; `npm test -w packages/sdk` fails if it drifts from `errors.rs`.

### In the browser

`testnetClient` signs with a `Keypair` and is meant for scripts and servers.
In a browser, never handle secret keys: build a `Client` with the connected
wallet's address and `signTransaction` instead.

```ts
import { Client, TESTNET, TESTNET_RPC_URL } from "@standing-order/sdk";

const client = new Client({
  ...TESTNET,
  rpcUrl: TESTNET_RPC_URL,
  publicKey: walletAddress,
  signTransaction: wallet.signTransaction,
});
```

## Examples

Four runnable scripts in [`examples/`](examples) cover the full lifecycle on
testnet. Each reads its configuration from environment variables and never
prints secret keys.

Prerequisites: Node 20+, `npm install` and `npm run build -w packages/sdk`
from the repository root, and funded testnet accounts (use
[Friendbot](https://developers.stellar.org/docs/learn/fundamentals/networks#friendbot)).
`CONTRACT_ID` and `RPC_URL` optionally override the testnet defaults.

| Script | Run as | Variables |
| --- | --- | --- |
| `create-plan.mjs` | merchant | `MERCHANT_SECRET`, optional `AMOUNT`, `PERIOD_SECS`, `TOKEN` |
| `subscribe.mjs` | subscriber | `SUBSCRIBER_SECRET`, `PLAN_ID`, optional `PERIODS` |
| `charge.mjs` | anyone (keeper) | `CALLER_SECRET`, `SUB_ID` |
| `cancel.mjs` | subscriber | `SUBSCRIBER_SECRET`, `SUB_ID` |

```sh
cd packages/sdk
MERCHANT_SECRET=S... node examples/create-plan.mjs
SUBSCRIBER_SECRET=S... PLAN_ID=1 node examples/subscribe.mjs
CALLER_SECRET=S... SUB_ID=1 node examples/charge.mjs
SUBSCRIBER_SECRET=S... SUB_ID=1 node examples/cancel.mjs
```

Contract failures are printed by name, for example
`contract error: NotDue (#7)`.

## Regenerating

After a new testnet deployment (or to target another network):

```sh
scripts/generate-bindings.sh [CONTRACT_ID] [NETWORK]
```

- `CONTRACT_ID`: deployed contract id (`C...`). Defaults to the newest
  `subscription-manager` row in `docs/deployments/testnet.md`.
- `NETWORK`: a Stellar CLI network name, default `testnet`. Another network
  needs an explicit `CONTRACT_ID`.

The script needs the [Stellar CLI](https://developers.stellar.org/docs/tools/cli)
and rewrites only `src/generated/index.ts`. Rebuild and commit the result.

The bindings describe the deployed contract, not `main`. The testnet
deployment (0.2.0) predates `subscribe_with_approval`, `charge_many`,
`cancel_many`, the plan-transfer functions and `get_subscription_status`, so
they appear here once a newer version is deployed and the bindings are
regenerated.

## Read-only client

`StandingOrderClient` reads plans and subscriptions as plain values. It signs
nothing. `@standing-order/react` builds its hooks on it.

```ts
import { StandingOrderClient } from "@standing-order/sdk";

const client = new StandingOrderClient({
  rpcUrl: "https://soroban-testnet.stellar.org",
  contractId: "C...",
});

const plan = await client.getPlan("1");
```

## Module formats

`npm run build` writes ES modules to `dist/` and CommonJS to `dist/cjs/`. The
`exports` map in `package.json` picks the right one. Check both after a build:

```sh
npm run verify:esm -w packages/sdk
npm run verify:cjs -w packages/sdk
```

## Maintenance scripts

- `npm run docs -w packages/sdk` writes an API reference to `docs/api/` with
  [TypeDoc](https://typedoc.org/).
- `npm run pack:release -w packages/sdk` builds and packs a release tarball. It
  doesn't publish anything.
- `npm run check:bindings -w packages/sdk` lists contract functions the generated
  client doesn't match. Add `-- --strict` to fail on drift.

`RpcClient` is a small JSON-RPC helper for calling Soroban RPC methods directly.
