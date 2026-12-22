import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";

import { EMPTY_STATE, STATE_VERSION, emptyState, loadState, saveState, type KeeperState } from "./state.js";

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "keeper-state-"));
    try {
        await run(dir);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

describe("loadState", () => {
    it("returns a fresh empty state when the file does not exist", async () => {
        await withTempDir(async (dir) => {
            const state = await loadState(join(dir, "nested", "state.json"));
            assert.deepEqual(state, EMPTY_STATE);
            assert.notStrictEqual(state, EMPTY_STATE);
            state.candidates.push("1");
            assert.deepEqual(EMPTY_STATE.candidates, []);
        });
    });

    it("rejects a corrupt file with an error that names the path and leaves the file alone", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await writeFile(path, "{ not json", "utf8");
            await assert.rejects(loadState(path), (err: Error) => {
                assert.match(err.message, /Invalid keeper state file/);
                assert.match(err.message, /state\.json/);
                assert.match(err.message, /Delete the file to start fresh/);
                return true;
            });
            assert.equal(await readFile(path, "utf8"), "{ not json");
        });
    });

    it("rejects a JSON file that is not an object", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await writeFile(path, "null", "utf8");
            await assert.rejects(loadState(path), /does not contain a JSON object/);
            await writeFile(path, "[1, 2]", "utf8");
            await assert.rejects(loadState(path), /does not contain a JSON object/);
        });
    });
});

describe("saveState", () => {
    it("creates the missing parent directories", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "a", "b", "state.json");
            await saveState(path, { ...emptyState(), cursor: 5, lastEventId: null, candidates: [] });
            assert.equal((await loadState(path)).cursor, 5);
        });
    });

    it("loads back exactly what was saved", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            const state: KeeperState = {
                ...emptyState(),
                cursor: 42,
                lastEventId: "ev-9",
                candidates: ["3", "1", "2"],
            };
            await saveState(path, state);
            assert.deepEqual(await loadState(path), state);
            assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { version: STATE_VERSION, ...state });
        });
    });

    it("replaces an existing file and leaves no temporary file behind", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await saveState(path, { ...emptyState(), cursor: 1, lastEventId: null, candidates: [] });
            await saveState(path, { ...emptyState(), cursor: 2, lastEventId: "b", candidates: ["1"] });
            assert.deepEqual(await loadState(path), {
                ...emptyState(),
                cursor: 2,
                lastEventId: "b",
                candidates: ["1"],
            });
            assert.deepEqual((await readdir(dir)).sort(), ["state.json"]);
        });
    });
});
