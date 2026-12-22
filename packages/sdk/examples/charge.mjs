// Charge a due subscription. charge is permissionless: any funded account
// can call it, usually a keeper.
//
//   CALLER_SECRET=S... SUB_ID=1 node examples/charge.mjs
import { bigintFromEnv, clientFor, keypairFromEnv, run } from "./_env.mjs";

run(async () => {
  const caller = keypairFromEnv("CALLER_SECRET");
  const subId = bigintFromEnv("SUB_ID");
  const client = clientFor(caller);

  if (!(await client.is_due({ sub_id: subId })).result) {
    const sub = (await client.get_subscription({ sub_id: subId })).result.unwrap();
    console.log(`subscription ${subId} is not due; next charge ${new Date(Number(sub.next_charge) * 1000).toISOString()}`);
    return;
  }
  await (await client.charge({ sub_id: subId })).signAndSend();
  const sub = (await client.get_subscription({ sub_id: subId })).result.unwrap();
  console.log(`charged subscription ${subId}: ${sub.charges} charges so far`);
});
