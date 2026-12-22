import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isValidContractAddress } from "./stellarAddress.js";

describe("isValidContractAddress", () => {
  it("accepts a well-formed contract address", () => {
    assert.equal(isValidContractAddress("CCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCW"), true);
  });

  it("rejects an address with the wrong length", () => {
    assert.equal(isValidContractAddress("CSHORT"), false);
  });

  it("rejects an address not starting with C", () => {
    assert.equal(isValidContractAddress("GCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCW"), false);
  });

  it("rejects an address with an invalid checksum", () => {
    assert.equal(isValidContractAddress("CCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCX"), false);
  });

  it("rejects an address with non-base32 characters", () => {
    assert.equal(isValidContractAddress("C!!!2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2X"), false);
  });

  it("trims surrounding whitespace before validating", () => {
    assert.equal(isValidContractAddress("  CCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCW  "), true);
  });
});
