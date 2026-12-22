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

### Errors

Contract errors come back in `result` as an `Err` holding the numeric code.
`Errors` maps each code to its name, matching the table in
[ARCHITECTURE.md](../../docs/ARCHITECTURE.md#error-codes).

```ts
import { Errors } from "@standing-order/sdk";

const res = (await asSubscriber.get_plan({ plan_id: 999_999n })).result;
if (res.isErr()) console.log(Errors[res.unwrapErr().code as keyof typeof Errors]); // { message: "PlanNotFound" }
```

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
