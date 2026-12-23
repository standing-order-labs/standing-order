// Creates a plan and subscribes to it on testnet with @standing-order/sdk.
// This is the README example as a runnable script:
//
//   npm run build -w packages/sdk
//   MERCHANT_SECRET=S... SUBSCRIBER_SECRET=S... npm run example:testnet -w packages/sdk
//
// Both accounts must exist on testnet with some XLM (fund them with Friendbot).
// Secret keys are read from the environment only; never commit them.
import { Asset, Keypair, TESTNET, testnetClient } from "../dist/index.js";

function keypairFromEnv(name) {
  const secret = process.env[name];
  if (!secret) {
    console.error(`Set ${name} to a funded testnet secret key (S...).`);
    process.exit(1);
  }
  return Keypair.fromSecret(secret);
}

const merchant = keypairFromEnv("MERCHANT_SECRET");
const subscriber = keypairFromEnv("SUBSCRIBER_SECRET");

// Native XLM through its Stellar Asset Contract. It must be on the contract's
// token allow-list (`is_token_allowed`), which it is on the testnet deployment.
const xlm = Asset.native().contractId(TESTNET.networkPassphrase);

// 1. The merchant creates a plan: 1 XLM (10,000,000 stroops) every hour.
const asMerchant = testnetClient({ keypair: merchant });
const allowed = await asMerchant.is_token_allowed({ token: xlm });
if (!allowed.result) throw new Error(`token ${xlm} is not on the allow-list`);

const createTx = await asMerchant.create_plan({
  merchant: merchant.publicKey(),
  token: xlm,
  amount: 10_000_000n,
  period: 3_600n,
});
const planId = (await createTx.signAndSend()).result.unwrap();
console.log(`plan ${planId} created by ${merchant.publicKey()}`);

// 2. The subscriber subscribes. The first period is paid immediately.
const asSubscriber = testnetClient({ keypair: subscriber });
const subscribeTx = await asSubscriber.subscribe({ subscriber: subscriber.publicKey(), plan_id: planId });
const subId = (await subscribeTx.signAndSend()).result.unwrap();
console.log(`subscription ${subId} created for ${subscriber.publicKey()}`);

// 3. Read it back. Reads are simulated, so they need no signature or fee.
const sub = (await asSubscriber.get_subscription({ sub_id: subId })).result.unwrap();
const due = (await asSubscriber.is_due({ sub_id: subId })).result;
console.log({
  plan_id: sub.plan_id,
  status: sub.status.tag,
  charges: sub.charges,
  next_charge: new Date(Number(sub.next_charge) * 1000).toISOString(),
  is_due: due,
});
