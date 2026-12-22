import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";

import { STATE_VERSION, emptyState, loadState, migrateState, saveState } from "./state.js";

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "keeper-state-version-"));
    try {
        await run(dir);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

const LEGACY = { cursor: 51234, lastEventId: "0000220046184316928-0000000001", candidates: ["7", "3"] };

/** What a file written before the later state fields loads as: same progress, the rest empty. */
const LOADED = { ...emptyState(), ...LEGACY };

describe("state file version (#165)", () => {
    it("writes the current version into every saved file", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await saveState(path, { ...emptyState(), cursor: 9, lastEventId: null, candidates: [] });
            assert.equal(JSON.parse(await readFile(path, "utf8")).version, STATE_VERSION);
        });
    });

    it("migrates an unversioned (pre-versioning) file and keeps its cursor", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await writeFile(path, JSON.stringify(LEGACY, null, 2), "utf8");

            const state = await loadState(path);
            assert.deepEqual(state, LOADED, "cursor, lastEventId and candidates survive the migration");

            // The next save writes the current format with the same progress.
            await saveState(path, state);
            assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { version: STATE_VERSION, ...LOADED });
        });
    });

    it("migrates an explicit older version the same way", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await writeFile(path, JSON.stringify({ version: 0, ...LEGACY }), "utf8");
            assert.deepEqual(await loadState(path), LOADED);
        });
    });

    it("loads a current-version file unchanged", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await writeFile(path, JSON.stringify({ version: STATE_VERSION, ...LEGACY }), "utf8");
            assert.deepEqual(await loadState(path), LOADED);
        });
    });

    it("refuses a file from a newer keeper with a clear message and leaves it untouched", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            const newer = JSON.stringify({
                version: STATE_VERSION + 1,
                cursor: 99,
                lastEventId: null,
                candidates: [],
                shards: [1],
            });
            await writeFile(path, newer, "utf8");

            await assert.rejects(loadState(path), (err: Error) => {
                assert.match(err.message, /state\.json/, "names the file");
                assert.match(
                    err.message,
                    new RegExp(`format version ${STATE_VERSION + 1}`),
                    "names the file's version",
                );
                assert.match(err.message, new RegExp(`versions up to ${STATE_VERSION}`), "names the supported version");
                assert.match(err.message, /left unchanged/);
                return true;
            });
            assert.equal(await readFile(path, "utf8"), newer, "the newer file is not rewritten");
        });
    });

    it("rejects a malformed version field as an invalid state file", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            for (const version of ["1", -1, 1.5, null]) {
                await writeFile(path, JSON.stringify({ version, ...LEGACY }), "utf8");
                await assert.rejects(
                    loadState(path),
                    /Invalid keeper state file .*"version" must be a non-negative integer/,
                );
            }
        });
    });

    it("migrateState brings any older object up to the current version", () => {
        const migrated = migrateState("state.json", { ...LEGACY });
        assert.equal(migrated["version"], STATE_VERSION);
        assert.equal(migrated["cursor"], LEGACY.cursor);
    });
});
