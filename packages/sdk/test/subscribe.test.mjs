import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeAllowance,
  DEFAULT_SAFETY_MARGIN_LEDGERS,
  LEDGER_SECONDS,
  MAX_ALLOWANCE_LEDGERS,
} from "../dist/index.js";

test("allowance is amount times periods", () => {
  const a = computeAllowance(10_000_000n, 3_600n, 12, 1_000);
  assert.equal(a.amount, 120_000_000n);
});

test("expiry covers every period plus the safety margin", () => {
  const a = computeAllowance(1n, 3_600n, 24, 1_000);
  assert.equal(a.expirationLedger, 1_000 + (3_600 * 24) / LEDGER_SECONDS + DEFAULT_SAFETY_MARGIN_LEDGERS);
  assert.equal(a.capped, false);
  const custom = computeAllowance(1n, 3_600n, 1, 0, 0);
  assert.equal(custom.expirationLedger, 720);
});

test("expiry is capped below the maximum entry TTL", () => {
  const a = computeAllowance(1n, 31_536_000n, 10, 5);
  assert.equal(a.expirationLedger, 5 + MAX_ALLOWANCE_LEDGERS);
  assert.equal(a.capped, true);
});

test("rejects bad input", () => {
  assert.throws(() => computeAllowance(1n, 60n, 0, 0), RangeError);
  assert.throws(() => computeAllowance(1n, 60n, 1.5, 0), RangeError);
  assert.throws(() => computeAllowance(0n, 60n, 1, 0), RangeError);
});
