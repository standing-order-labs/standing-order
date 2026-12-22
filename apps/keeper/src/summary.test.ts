import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatSummary } from "./summary.js";

const result = { checked: 3, due: 2, charged: 1, failed: 1, skipped: 0, events: 4, cursor: 1234 };

describe("--json-summary (#160)", () => {
    it("is the tick result as one line of valid JSON", () => {
        const line = formatSummary(result);
        assert.ok(!line.includes("\n"));
        assert.deepEqual(JSON.parse(line), { ok: true, ...result });
    });

    it("reports a failed tick with ok false and the error", () => {
        assert.deepEqual(JSON.parse(formatSummary(null, "rpc down")), { ok: false, error: "rpc down" });
    });
});
