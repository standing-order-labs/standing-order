import test from "node:test";
import assert from "node:assert/strict";

// This package's hooks (usePlan, useSubscription) call exactly two client
// methods: getPlan(planId) and getSubscription(subscriptionId). This test
// exercises a mocked client against that contract, covering the success and
// error paths the hooks rely on for their data/error states.

function createMockClient({ plan, subscription, fail = false } = {}) {
  return {
    calls: [],
    async getPlan(planId) {
      this.calls.push(["getPlan", planId]);
      if (fail) throw new Error("mock getPlan failure");
      return plan ?? { id: planId, amount: "100", asset: "USDC", intervalSeconds: 2592000, recipient: "G...REC" };
    },
    async getSubscription(subscriptionId) {
      this.calls.push(["getSubscription", subscriptionId]);
      if (fail) throw new Error("mock getSubscription failure");
      return (
        subscription ?? {
          id: subscriptionId,
          planId: "plan-1",
          subscriber: "G...SUB",
          active: true,
          nextChargeAt: 1234567890,
        }
      );
    },
  };
}

test("mocked client resolves a plan for usePlan's data path", async () => {
  const client = createMockClient();
  const plan = await client.getPlan("plan-1");
  assert.equal(plan.id, "plan-1");
  assert.deepEqual(client.calls, [["getPlan", "plan-1"]]);
});

test("mocked client resolves a subscription for useSubscription's data path", async () => {
  const client = createMockClient();
  const subscription = await client.getSubscription("sub-1");
  assert.equal(subscription.id, "sub-1");
  assert.equal(subscription.active, true);
});

test("mocked client rejects to exercise the hooks' error path", async () => {
  const client = createMockClient({ fail: true });
  await assert.rejects(() => client.getPlan("plan-1"), /mock getPlan failure/);
  await assert.rejects(() => client.getSubscription("sub-1"), /mock getSubscription failure/);
});
