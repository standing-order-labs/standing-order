// Run after `npm run build`: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ContractErrorCode, StandingOrderError, toNamedError, isContractError } from "../dist/index.js";

const errorsRs = readFileSync(new URL("../../../contracts/subscription-manager/src/errors.rs", import.meta.url), "utf8");
const variants = [...errorsRs.matchAll(/^\s*(\w+)\s*=\s*(\d+)\s*,/gm)].map(([, name, code]) => [name, Number(code)]);

test("errors.rs parses to at least one variant", () => {
  assert.ok(variants.length > 0);
});

test("every errors.rs variant is mapped with the same code", () => {
  for (const [name, code] of variants) {
    assert.equal(ContractErrorCode[name], code, `${name} = ${code} is missing or wrong in src/errors.ts`);
  }
});

test("the mapping has no variants that errors.rs lacks", () => {
  assert.deepEqual(Object.keys(ContractErrorCode).sort(), variants.map(([n]) => n).sort());
});

test("simulation error text maps to a named error", () => {
  const raw = new Error("HostError: Error(Contract, #7)\nEvent log: ...");
  const named = toNamedError(raw);
  assert.ok(named instanceof StandingOrderError);
  assert.equal(named.errorName, "NotDue");
  assert.equal(named.code, 7);
  assert.equal(named.cause, raw);
  assert.ok(isContractError(named, "NotDue"));
  assert.ok(!isContractError(named, "PaymentFailed"));
});

test("generated client Err values and bare codes map", () => {
  assert.equal(toNamedError({ message: "PaymentFailed" }).errorName, "PaymentFailed");
  assert.equal(toNamedError(16).errorName, "PlanFull");
});

test("unknown errors pass through unchanged", () => {
  const net = new Error("socket hang up");
  assert.equal(toNamedError(net), net);
  const unknownCode = new Error("Error(Contract, #999)");
  assert.equal(toNamedError(unknownCode), unknownCode);
  assert.equal(toNamedError("nope"), "nope");
  assert.equal(toNamedError(undefined), undefined);
});
