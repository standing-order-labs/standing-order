import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { jitteredDelay } from "./util.js";

describe("jitteredDelay", () => {
  it("returns the base delay when jitter is disabled", () => {
    assert.equal(jitteredDelay(60_000, 0, () => 0.9), 60_000);
  });

  it("spreads the delay by up to the configured percentage", () => {
    assert.equal(jitteredDelay(1_000, 50, () => 0), 500);
    assert.equal(jitteredDelay(1_000, 50, () => 0.5), 1_000);
    assert.equal(jitteredDelay(1_000, 50, () => 1), 1_500);
  });

  it("stays within the jitter window with the default random source", () => {
    for (let i = 0; i < 100; i++) {
      const delay = jitteredDelay(1_000, 50);
      assert.ok(delay >= 500 && delay <= 1_500, `delay ${delay} outside 500..1500`);
    }
  });
});
