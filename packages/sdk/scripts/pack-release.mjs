#!/usr/bin/env node
// Builds packages/sdk and attaches a packed tarball (via `npm pack`) to the
// release artifacts, without publishing the package to any npm registry.
//
// Usage: node scripts/pack-release.mjs [outDir]
//
// Intended to run from CI on a GitHub Release (see
// .github/workflows/sdk-release-tarball.yml), which uploads the resulting
// .tgz as a release asset via `gh release upload`.

import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = process.argv[2] ?? join(pkgRoot, "release-artifacts");

mkdirSync(outDir, { recursive: true });

// Build first so dist/ is present in the packed tarball.
execFileSync("npm", ["run", "build"], { cwd: pkgRoot, stdio: "inherit" });

// `npm pack --json` prints the resulting filename without publishing
// anything to a registry.
const packOutput = execFileSync("npm", ["pack", "--json"], {
  cwd: pkgRoot,
  encoding: "utf8",
});
const [{ filename }] = JSON.parse(packOutput);

const src = join(pkgRoot, filename);
const dest = join(outDir, filename);
if (!existsSync(src)) {
  throw new Error(`expected npm pack output at ${src}`);
}
renameSync(src, dest);

console.log(`Packed tarball written to ${dest}`);
