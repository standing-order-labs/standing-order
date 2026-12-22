// Cancel a subscription as its subscriber.
//
//   SUBSCRIBER_SECRET=S... SUB_ID=1 node examples/cancel.mjs
import { bigintFromEnv, clientFor, keypairFromEnv, run } from "./_env.mjs";

run(async () => {
  const subscriber = keypairFromEnv("SUBSCRIBER_SECRET");
  const subId = bigintFromEnv("SUB_ID");
  const client = clientFor(subscriber);

  await (await client.cancel({ sub_id: subId })).signAndSend();
  const sub = (await client.get_subscription({ sub_id: subId })).result.unwrap();
  console.log(`subscription ${subId} is now ${sub.status.tag}`);
});
