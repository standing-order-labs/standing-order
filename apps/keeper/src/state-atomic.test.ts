import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";

import { emptyState, loadState, nodeStateFs, renameWithRetry, saveState, type StateFs } from "./state.js";

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "keeper-state-atomic-"));
    try {
        await run(dir);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

const OLD = { ...emptyState(), cursor: 10, lastEventId: "old", candidates: ["1"] };
const NEW = { ...emptyState(), cursor: 11, lastEventId: "new", candidates: ["1", "2"] };

function errno(code: string): NodeJS.ErrnoException {
    return Object.assign(new Error(`${code}: simulated`), { code });
}

describe("atomic state writes (#166)", () => {
    it("a failure between write and rename leaves the old file intact and no temp file behind", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await saveState(path, OLD);
            const before = await readFile(path, "utf8");

            let written: string | undefined;
            const crashBeforeRename: StateFs = {
                ...nodeStateFs,
                async writeDurably(tmp, data) {
                    await nodeStateFs.writeDurably(tmp, data);
                    written = tmp;
                },
                async rename() {
                    throw errno("EIO");
                },
            };
            await assert.rejects(saveState(path, NEW, crashBeforeRename), /EIO: simulated/);

            assert.ok(written, "the new state was written to a temporary file first");
            assert.equal(dirname(written), dir, "the temporary file is in the state file's directory");
            assert.equal(await readFile(path, "utf8"), before, "the old file is byte-for-byte intact");
            assert.deepEqual(await loadState(path), OLD);
            assert.deepEqual(await readdir(dir), ["state.json"], "the temporary file was removed");
        });
    });

    it("a failure while writing (e.g. disk full) leaves the old file intact", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await saveState(path, OLD);
            const truncated: StateFs = {
                ...nodeStateFs,
                async writeDurably(tmp, data) {
                    await writeFile(tmp, data.slice(0, 5), "utf8");
                    throw errno("ENOSPC");
                },
            };
            await assert.rejects(saveState(path, NEW, truncated), /ENOSPC/);
            assert.deepEqual(await loadState(path), OLD);
            assert.deepEqual(await readdir(dir), ["state.json"]);
        });
    });

    it("a successful save replaces the file and leaves only the state file", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await saveState(path, OLD);
            await saveState(path, NEW);
            assert.deepEqual(await loadState(path), NEW);
            assert.deepEqual(await readdir(dir), ["state.json"]);
        });
    });

    it("concurrent saves use distinct temporary files and leave a valid state", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "state.json");
            await Promise.all(Array.from({ length: 8 }, (_, i) => saveState(path, { ...NEW, cursor: i })));
            const final = await loadState(path);
            assert.ok(final.cursor >= 0 && final.cursor < 8);
            assert.deepEqual(await readdir(dir), ["state.json"]);
        });
    });
});

describe("renameWithRetry (Windows sharing violations)", () => {
    it("retries EPERM/EACCES/EBUSY and then succeeds", async () => {
        const codes = ["EPERM", "EBUSY", "EACCES"];
        let calls = 0;
        await renameWithRetry("a", "b", 5, async () => {
            calls += 1;
            const code = codes.shift();
            if (code) throw errno(code);
        });
        assert.equal(calls, 4);
    });

    it("does not retry other errors", async () => {
        let calls = 0;
        await assert.rejects(
            renameWithRetry("a", "b", 5, async () => {
                calls += 1;
                throw errno("ENOENT");
            }),
            /ENOENT/,
        );
        assert.equal(calls, 1);
    });

    it("gives up after the last attempt", async () => {
        let calls = 0;
        await assert.rejects(
            renameWithRetry("a", "b", 3, async () => {
                calls += 1;
                throw errno("EPERM");
            }),
            /EPERM/,
        );
        assert.equal(calls, 3);
    });
});
