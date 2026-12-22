import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseFlags } from "./cli.js";

describe("parseFlags", () => {
    it("enables dry-run with --dry-run", () => {
        assert.equal(parseFlags(["--dry-run"]).dryRun, true);
    });

    it("defaults all boolean flags to false", () => {
        const flags = parseFlags([]);
        assert.equal(flags.dryRun, false);
        assert.equal(flags.once, false);
        assert.equal(flags.reconcile, false);
        assert.equal(flags.forceBackfill, false);
    });

    it("parses --dry-run together with --once", () => {
        const flags = parseFlags(["--dry-run", "--once"]);
        assert.equal(flags.dryRun, true);
        assert.equal(flags.once, true);
    });

    it("leaves dry-run disabled with --once alone", () => {
        const flags = parseFlags(["--once"]);
        assert.equal(flags.once, true);
        assert.equal(flags.dryRun, false);
    });
});

describe("--json-summary flag", () => {
    it("is off unless passed", () => {
        assert.equal(parseFlags(["--once"]).jsonSummary, false);
        assert.equal(parseFlags(["--once", "--json-summary"]).jsonSummary, true);
    });
});
