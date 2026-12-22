import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    EXIT_CHARGE_FAILED,
    EXIT_CONFIG_ERROR,
    EXIT_OK,
    backoffCapTicks,
    backoffTicks,
    exitCodeFor,
    jitteredDelay,
} from "./policy.js";

describe("--once exit codes (#159)", () => {
    it("0 when nothing failed, 1 when a charge failed or the pass did not run", () => {
        assert.equal(exitCodeFor({ failed: 0 }), EXIT_OK);
        assert.equal(exitCodeFor({ failed: 1 }), EXIT_CHARGE_FAILED);
        assert.equal(exitCodeFor({ failed: 7 }), 1);
        assert.equal(exitCodeFor(null), 1);
        assert.deepEqual([EXIT_OK, EXIT_CHARGE_FAILED, EXIT_CONFIG_ERROR], [0, 1, 2]);
    });
});

describe("poll jitter (#162)", () => {
    it("0% leaves the interval alone and never calls the random source", () => {
        assert.equal(
            jitteredDelay(60_000, 0, () => assert.fail("not called")),
            60_000,
        );
    });

    it("spreads by up to the percentage either way, deterministically", () => {
        assert.equal(
            jitteredDelay(60_000, 10, () => 0),
            54_000,
        );
        assert.equal(
            jitteredDelay(60_000, 10, () => 0.5),
            60_000,
        );
        assert.equal(
            jitteredDelay(60_000, 10, () => 0.75),
            63_000,
        );
        for (let i = 0; i < 200; i++) {
            const d = jitteredDelay(60_000, 50);
            assert.ok(d >= 30_000 && d <= 90_000, String(d));
        }
    });

    it("is capped at 50% even if asked for more", () => {
        assert.equal(
            jitteredDelay(1_000, 90, () => 0),
            500,
        );
    });
});

describe("failure backoff (#163)", () => {
    it("does not back off below the threshold", () => {
        assert.equal(backoffTicks(1, 3, 1440), 0);
        assert.equal(backoffTicks(2, 3, 1440), 0);
    });

    it("grows exponentially from the threshold", () => {
        assert.deepEqual(
            [3, 4, 5, 6, 7].map((n) => backoffTicks(n, 3, 1440)),
            [1, 2, 4, 8, 16],
        );
    });

    it("is capped at 24 hours of ticks", () => {
        assert.equal(backoffCapTicks(60_000), 1440);
        assert.equal(backoffCapTicks(3_600_000), 24);
        assert.equal(backoffCapTicks(2 * 86_400_000), 1, "at least one tick");
        assert.equal(backoffTicks(20, 3, 1440), 1440);
        assert.equal(backoffTicks(10_000, 3, 1440), 1440, "no overflow");
    });
});
