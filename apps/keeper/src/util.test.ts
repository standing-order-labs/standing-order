import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { jitteredDelay } from "./util.js";

describe("jitteredDelay", () => {
  it("returns the base delay when jitter is disabled", () => {
    assert.equal(jitteredDelay(60_000, 0, () => assert.fail("unexpected random draw")), 60_000);
  });

  it("spreads the delay by up to the configured percentage", () => {
    assert.equal(jitteredDelay(1_000, 50, () => 0), 500);
    assert.equal(jitteredDelay(1_000, 50, () => 0.5), 1_000);
    assert.equal(jitteredDelay(1_000, 50, () => 1), 1_500);
  });

  it("rounds fractional milliseconds for a non-default percentage", () => {
    assert.equal(jitteredDelay(1_000, 7, () => 0.125), 948);
    assert.equal(jitteredDelay(1_000, 7, () => 0.875), 1_053);
  });
});
