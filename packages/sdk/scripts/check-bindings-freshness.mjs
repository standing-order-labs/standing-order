#!/usr/bin/env node
// Reports drift between the contract's public functions and the generated
// client in src/generated/index.ts.
//
// The bindings are generated from the contract deployed on testnet (see
// scripts/generate-bindings.sh), so drift is expected between a contract change
// and the next deployment. It is a warning by default; pass --strict to fail.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const contract = readFileSync(
  join(pkgRoot, "..", "..", "contracts", "subscription-manager", "src", "lib.rs"),
  "utf8",
);
const bindings = readFileSync(join(pkgRoot, "src", "generated", "index.ts"), "utf8");

const names = (text, pattern) => new Set([...text.matchAll(pattern)].map((m) => m[1]));
const inContract = names(contract, /^\s*pub fn (\w+)\(\s*_?env: Env/gm);
inContract.delete("__constructor"); // runs at deployment; not a client method
const inBindings = names(bindings, /^\s*(\w+): this\.txFromJSON</gm);
if (inContract.size === 0 || inBindings.size === 0) {
  throw new Error("could not parse the contract or the generated bindings");
}

const missing = [...inContract].filter((n) => !inBindings.has(n)).sort();
const removed = [...inBindings].filter((n) => !inContract.has(n)).sort();

if (missing.length === 0 && removed.length === 0) {
  console.log(`Bindings cover all ${inContract.size} contract functions.`);
} else {
  const parts = [];
  if (missing.length > 0) parts.push(`missing from the bindings: ${missing.join(", ")}`);
  if (removed.length > 0) parts.push(`no longer in the contract: ${removed.join(", ")}`);
  const message = `SDK bindings are stale (${parts.join("; ")}). Redeploy, then run scripts/generate-bindings.sh.`;
  console.log(process.env.GITHUB_ACTIONS ? `::warning file=packages/sdk/src/generated/index.ts::${message}` : message);
  if (process.argv.includes("--strict")) process.exitCode = 1;
}
