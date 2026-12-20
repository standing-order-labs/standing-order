import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";

import { EMPTY_STATE, loadState, saveState, STATE_VERSION, type KeeperState } from "./state.js";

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
      await saveState(path, { cursor: 5, lastEventId: null, candidates: [] });
      assert.equal((await loadState(path)).cursor, 5);
    });
  });

  it("loads back exactly what was saved", async () => {
    await withTempDir(async (dir) => {
      const path = join(dir, "state.json");
      const state: KeeperState = { cursor: 42, lastEventId: "ev-9", candidates: ["3", "1", "2"] };
      await saveState(path, state);
      assert.deepEqual(await loadState(path), state);
      assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
        version: STATE_VERSION,
        ...state,
      });
    });
  });

  it("replaces an existing file and leaves no temporary file behind", async () => {
    await withTempDir(async (dir) => {
      const path = join(dir, "state.json");
      await saveState(path, { cursor: 1, lastEventId: null, candidates: [] });
      await saveState(path, { cursor: 2, lastEventId: "b", candidates: ["1"] });
      assert.deepEqual(await loadState(path), { cursor: 2, lastEventId: "b", candidates: ["1"] });
      assert.deepEqual((await readdir(dir)).sort(), ["state.json"]);
    });
  });
});

describe("state file versioning", () => {
  it("adds the version on the next save without losing the legacy state", async () => {
    await withTempDir(async (dir) => {
      const path = join(dir, "state.json");
      const legacy = { cursor: 99, lastEventId: "ev-1", candidates: ["4"] };
      const raw = JSON.stringify(legacy);
      await writeFile(path, raw, "utf8");

      const loaded = await loadState(path);
      assert.deepEqual(loaded, legacy);
      assert.equal(await readFile(path, "utf8"), raw);
      await saveState(path, loaded);
      assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
        ...legacy,
        version: STATE_VERSION,
      });
    });
  });

  it("writes the current format even if the caller carries an old version field", async () => {
    await withTempDir(async (dir) => {
      const path = join(dir, "state.json");
      const state = { ...EMPTY_STATE, version: 0 };
      await saveState(path, state);
      assert.equal(JSON.parse(await readFile(path, "utf8")).version, STATE_VERSION);
    });
  });

  it("refuses a newer version with a clear error and leaves the file alone", async () => {
    await withTempDir(async (dir) => {
      const path = join(dir, "state.json");
      const raw = JSON.stringify({
        version: STATE_VERSION + 1,
        cursor: 12,
        lastEventId: null,
        candidates: [],
      });
      await writeFile(path, raw, "utf8");
      await assert.rejects(loadState(path), (err: Error) => {
        assert.match(err.message, new RegExp(`format version ${STATE_VERSION + 1}`));
        assert.match(err.message, /Upgrade the keeper/);
        assert.doesNotMatch(err.message, /Delete the file/);
        return true;
      });
      assert.equal(await readFile(path, "utf8"), raw);
    });
  });

  it("rejects a version that is not a positive integer", async () => {
    await withTempDir(async (dir) => {
      const path = join(dir, "state.json");
      for (const version of ["2", 0, -1, 1.5, null]) {
        await writeFile(path, JSON.stringify({ version, cursor: 1 }), "utf8");
        await assert.rejects(loadState(path), /version field is not a positive integer/);
      }
    });
  });
});
