import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CONTRACT_ERRORS, firstLine, parseSimulationError } from "./contract-errors.js";

describe("contract error codes", () => {
    it("match contracts/subscription-manager/src/errors.rs", () => {
        const rust = readFileSync(
            join(import.meta.dirname, "..", "..", "..", "contracts", "subscription-manager", "src", "errors.rs"),
            "utf8",
        );
        const declared = Object.fromEntries(
            [...rust.matchAll(/^\s*(\w+) = (\d+),/gm)].map((m) => [Number(m[2]), m[1]]),
        );
        assert.ok(Object.keys(declared).length > 20);
        assert.deepEqual({ ...CONTRACT_ERRORS }, declared);
    });

    it("parses contract and host error codes from simulation errors", () => {
        assert.deepEqual(parseSimulationError("HostError: Error(Contract, #8)\n\nEvent log ..."), {
            code: "Contract#8",
            name: "PaymentFailed",
        });
        assert.deepEqual(parseSimulationError("HostError: Error(Contract, #99)"), { code: "Contract#99" });
        assert.deepEqual(parseSimulationError("HostError: Error(Budget, ExceededLimit)"), {
            code: "Budget#ExceededLimit",
        });
        assert.equal(parseSimulationError("transaction simulation failed"), undefined);
        assert.equal(firstLine("HostError: Error(Contract, #8)\n\nEvent log"), "HostError: Error(Contract, #8)");
    });
});
