import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { exitCodeFor, parseFlags } from "./cli.js";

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

it("exits with 2 for invalid configuration before starting a pass", () => {
  const entry = fileURLToPath(new URL("./index.ts", import.meta.url));
  const result = spawnSync(process.execPath, ["--import", "tsx", entry, "--once"], {
    env: { ...process.env, CONTRACT_ID: "" },
    encoding: "utf8",
    timeout: 10_000,
  });

  assert.equal(result.status, 2, result.stderr);
});

describe("exitCodeFor", () => {
  it("returns 0 when no check or charge failed", () => {
    assert.equal(exitCodeFor({ failed: 0 }), 0);
  });

  it("returns 1 when at least one check or charge failed", () => {
    assert.equal(exitCodeFor({ failed: 1 }), 1);
    assert.equal(exitCodeFor({ failed: 7 }), 1);
  });
});
