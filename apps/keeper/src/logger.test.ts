import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

import { logger } from "./logger.js";
import { errorMessage } from "./util.js";

const SECRET = "S" + "A".repeat(55);

function captured(method: "log" | "error", fn: () => void): string {
  const calls: unknown[][] = [];
  const spy = mock.method(console, method, (...args: unknown[]) => {
    calls.push(args);
  });
  try {
    fn();
  } finally {
    spy.mock.restore();
  }
  assert.equal(calls.length, 1);
  return String(calls[0][0]);
}

describe("logger redaction", () => {
  it("redacts values under keys containing secret, seed or private", () => {
    const line = captured("log", () =>
      logger.info("loaded config", {
        KEEPER_SECRET: "topsecretvalue",
        seedPhrase: "abandon abandon abandon",
        privateKey: "deadbeef",
      }),
    );
    const parsed = JSON.parse(line);
    assert.equal(parsed.KEEPER_SECRET, "[redacted]");
    assert.equal(parsed.seedPhrase, "[redacted]");
    assert.equal(parsed.privateKey, "[redacted]");
  });

  it("redacts secret-shaped string values regardless of key name", () => {
    const line = captured("log", () => logger.info("signed", { signer: SECRET }));
    const parsed = JSON.parse(line);
    assert.equal(parsed.signer, "[redacted]");
  });

  it("redacts secrets nested inside objects", () => {
    const line = captured("log", () =>
      logger.info("submitted", {
        tx: { envelope: { KEEPER_SECRET: SECRET }, hash: "abc123" },
      }),
    );
    const parsed = JSON.parse(line);
    assert.equal(parsed.tx.envelope.KEEPER_SECRET, "[redacted]");
    assert.equal(parsed.tx.hash, "abc123");
  });

  it("redacts a secret-shaped substring embedded in an error message", () => {
    const err = new Error(`submission failed for source account using seed ${SECRET} in envelope`);
    const line = captured("error", () => logger.error("charge failed", { error: errorMessage(err) }));
    const parsed = JSON.parse(line);
    assert.ok(!parsed.error.includes(SECRET));
    assert.ok(parsed.error.includes("[redacted]"));
    assert.ok(parsed.error.includes("submission failed"));
  });

  it("leaves normal fields and bigint handling unchanged", () => {
    const line = captured("log", () => logger.info("tick", { ledger: 12345n, checked: 3, cursor: "100" }));
    const parsed = JSON.parse(line);
    assert.equal(parsed.ledger, "12345");
    assert.equal(parsed.checked, 3);
    assert.equal(parsed.cursor, "100");
  });
});
