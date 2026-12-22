import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { buildInfo, buildInfoFields, formatBuildInfo, gitCommitFromEnv, readPackageVersion } from "./build-info.js";

describe("build info at startup (#174)", () => {
    it("reads the keeper's own package.json version", () => {
        const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as {
            version: string;
        };
        assert.equal(readPackageVersion(), pkg.version);
    });

    it("falls back to 'unknown' when package.json is missing or has no version", async () => {
        const dir = await mkdtemp(join(tmpdir(), "keeper-build-info-"));
        try {
            assert.equal(readPackageVersion(pathToFileURL(join(dir, "missing.json"))), "unknown");
            await writeFile(join(dir, "p.json"), JSON.stringify({ name: "x" }));
            assert.equal(readPackageVersion(pathToFileURL(join(dir, "p.json"))), "unknown");
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("logs GIT_COMMIT when present, trimmed", () => {
        assert.equal(gitCommitFromEnv({ GIT_COMMIT: " 3f9c2ab \n" }), "3f9c2ab");
        assert.equal(gitCommitFromEnv({ GIT_COMMIT: "v0.2.0" }), "v0.2.0");
        assert.equal(gitCommitFromEnv({}), undefined);
        assert.equal(gitCommitFromEnv({ GIT_COMMIT: "" }), undefined, "the image's empty default means 'not set'");
    });

    it("ignores a GIT_COMMIT that isn't a plain revision", () => {
        assert.equal(gitCommitFromEnv({ GIT_COMMIT: "abc\nlevel=error" }), undefined);
        assert.equal(gitCommitFromEnv({ GIT_COMMIT: "a".repeat(65) }), undefined);
    });

    it("formats the startup fields and one-line form", () => {
        const withCommit = buildInfo({ GIT_COMMIT: "3f9c2ab" }, "0.1.0");
        assert.deepEqual(buildInfoFields(withCommit), { version: "0.1.0", commit: "3f9c2ab" });
        assert.equal(formatBuildInfo(withCommit), "0.1.0 (3f9c2ab)");

        const withoutCommit = buildInfo({}, "0.1.0");
        assert.deepEqual(buildInfoFields(withoutCommit), { version: "0.1.0" }, "no commit field at all when unset");
        assert.equal(formatBuildInfo(withoutCommit), "0.1.0");
    });

    it("the Dockerfile passes GIT_COMMIT through as a build argument", () => {
        const dockerfile = readFileSync(join(import.meta.dirname, "..", "Dockerfile"), "utf8");
        assert.match(dockerfile, /^ARG GIT_COMMIT=""$/m);
        assert.match(dockerfile, /^ENV GIT_COMMIT=\$\{GIT_COMMIT\}$/m);
    });
});
