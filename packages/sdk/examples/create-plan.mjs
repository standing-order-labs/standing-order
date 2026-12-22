// Create a plan as the merchant.
//
//   MERCHANT_SECRET=S... [AMOUNT=10000000] [PERIOD_SECS=3600] [TOKEN=C...] \
//     node examples/create-plan.mjs
//
// TOKEN defaults to native XLM's Stellar Asset Contract, which is on the
// testnet deployment's allow-list. AMOUNT is in the token's smallest unit.
import { Asset, TESTNET } from "../dist/index.js";
import { clientFor, keypairFromEnv, run } from "./_env.mjs";

run(async () => {
  const merchant = keypairFromEnv("MERCHANT_SECRET");
  const token = process.env.TOKEN || Asset.native().contractId(TESTNET.networkPassphrase);
  const amount = BigInt(process.env.AMOUNT ?? "10000000");
  const period = BigInt(process.env.PERIOD_SECS ?? "3600");

  const client = clientFor(merchant);
  if (!(await client.is_token_allowed({ token })).result) throw new Error(`token ${token} is not on the allow-list`);

  const tx = await client.create_plan({ merchant: merchant.publicKey(), token, amount, period });
  const planId = (await tx.signAndSend()).result.unwrap();
  console.log(`plan ${planId} created by ${merchant.publicKey()}: ${amount} every ${period}s of ${token}`);
});
