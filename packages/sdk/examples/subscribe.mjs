// Approve the allowance and subscribe to a plan, using prepareSubscribe.
//
//   SUBSCRIBER_SECRET=S... PLAN_ID=1 [PERIODS=12] node examples/subscribe.mjs
//
// The allowance covers PERIODS charges (the first is paid immediately).
import { prepareSubscribe } from "../dist/index.js";
import { bigintFromEnv, clientFor, keypairFromEnv, run } from "./_env.mjs";

run(async () => {
  const subscriber = keypairFromEnv("SUBSCRIBER_SECRET");
  const planId = bigintFromEnv("PLAN_ID");
  const periods = Number(process.env.PERIODS ?? "12");

  const prepared = await prepareSubscribe({
    client: clientFor(subscriber),
    subscriber: subscriber.publicKey(),
    planId,
    periods,
  });
  const { amount, expirationLedger, capped } = prepared.allowance;
  console.log(`approving ${amount} of ${prepared.token} until ledger ${expirationLedger}${capped ? " (capped)" : ""}`);

  const subId = await prepared.signAndSend();
  console.log(`subscription ${subId} created for ${subscriber.publicKey()} on plan ${planId}`);
});
