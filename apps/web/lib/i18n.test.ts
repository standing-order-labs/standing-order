import { describe, it } from "node:test";
import assert from "node:assert/strict";
import en from "../messages/en.json" with { type: "json" };
import es from "../messages/es.json" with { type: "json" };

function keyPaths(obj: unknown, prefix = ""): string[] {
  if (Array.isArray(obj)) {
    // Arrays (e.g. howItWorks.steps) are checked for equal length by the caller,
    // not walked key-by-key, since their items are plain translated strings.
    return [prefix];
  }
  if (obj && typeof obj === "object") {
    return Object.entries(obj as Record<string, unknown>).flatMap(([key, value]) =>
      keyPaths(value, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [prefix];
}

describe("message catalogs", () => {
  it("have the exact same set of keys in every language", () => {
    const enKeys = keyPaths(en).sort();
    const esKeys = keyPaths(es).sort();
    assert.deepEqual(esKeys, enKeys, "es.json is missing or has extra keys compared to en.json");
  });

  it("have the same number of how-it-works steps in every language", () => {
    assert.equal(es.howItWorks.steps.length, en.howItWorks.steps.length);
  });

  it("fails loudly when a key is deleted from one language only", () => {
    const withoutKey = { ...en, footer: { ...en.footer } } as Record<string, unknown>;
    delete (withoutKey.footer as Record<string, unknown>).security;
    assert.notDeepEqual(keyPaths(withoutKey).sort(), keyPaths(es).sort());
  });
});
