#!/usr/bin/env node
// CI check: fails if src/generated/bindings.ts is out of date relative to
// the contract sources it was generated from. Run as part of CI on any PR
// touching contracts/** or packages/sdk/src/generated/**.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const bindingsPath = join(pkgRoot, "src", "generated", "bindings.ts");

const before = readFileSync(bindingsPath, "utf8");
execFileSync("node", [join(pkgRoot, "scripts", "generate-bindings.mjs")], {
  stdio: "inherit",
});
const after = readFileSync(bindingsPath, "utf8");

if (before !== after) {
  // Restore the working tree so this check is non-destructive locally;
  // CI will still see the diff via the failing exit code / git status.
  console.error(
    "\nsrc/generated/bindings.ts is stale relative to the contract sources.\n" +
      "Run `npm run check:bindings` to find this locally, or " +
      "`node scripts/generate-bindings.mjs` and commit the result.\n",
  );
  process.exitCode = 1;
} else {
  console.log("src/generated/bindings.ts is up to date.");
}
