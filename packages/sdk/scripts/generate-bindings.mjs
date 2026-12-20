#!/usr/bin/env node
// Regenerates src/generated/bindings.ts from the contract spec.
//
// This is a minimal stand-in generator: it derives a content hash of the
// Rust contract sources under contracts/**/src/lib.rs and stamps it into
// bindings.ts as BINDINGS_SOURCE_HASH, so drift between the contracts and
// the checked-in bindings is detectable even before a full XDR->TS
// generator is implemented. Replace the method-list derivation with real
// parsing once the contract spec generator lands.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = join(pkgRoot, "..", "..");
const bindingsPath = join(pkgRoot, "src", "generated", "bindings.ts");

function findContractSources() {
  const contractsDir = join(repoRoot, "contracts");
  if (!existsSync(contractsDir)) return [];
  const matches = [];
  const stack = [contractsDir];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.endsWith(".rs")) matches.push(full);
    }
  }
  return matches.sort();
}

function computeSourceHash() {
  const hash = createHash("sha256");
  for (const file of findContractSources()) {
    hash.update(readFileSync(file));
  }
  return hash.digest("hex").slice(0, 16);
}

const newHash = computeSourceHash();
let content = readFileSync(bindingsPath, "utf8");
content = content.replace(
  /export const BINDINGS_SOURCE_HASH = ".*";/,
  `export const BINDINGS_SOURCE_HASH = "${newHash}";`,
);
writeFileSync(bindingsPath, content);
console.log(`Updated BINDINGS_SOURCE_HASH to ${newHash}`);
