import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { promisify } from "node:util";

import {
    STALE_AFTER_INTERVALS,
    checkHeartbeat,
    heartbeatPath,
    heartbeatStatus,
    pollIntervalMsFromEnv,
    touchHeartbeat,
} from "./heartbeat.js";

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "keeper-heartbeat-"));
    try {
        await run(dir);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

const MINUTE = 60_000;

describe("heartbeat (#167)", () => {
    it("is off unless KEEPER_HEARTBEAT_PATH is set", async () => {
        assert.equal(heartbeatPath({}), null);
        assert.equal(heartbeatPath({ KEEPER_HEARTBEAT_PATH: "  " }), null);
        assert.equal(heartbeatPath({ KEEPER_HEARTBEAT_PATH: "/tmp/hb" }), "/tmp/hb");
        await touchHeartbeat(null); // no-op, no throw
    });

    it("touchHeartbeat creates the file (and its directory) and moves its mtime forward", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "run", "heartbeat");
            await touchHeartbeat(path, new Date(1_000_000));
            assert.equal(Math.round((await stat(path)).mtimeMs), 1_000_000);
            await touchHeartbeat(path, new Date(2_000_000));
            assert.equal(Math.round((await stat(path)).mtimeMs), 2_000_000);
        });
    });

    it("touching keeps the file's contents (it is only a timestamp)", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "heartbeat");
            await writeFile(path, "", "utf8");
            await touchHeartbeat(path);
            assert.equal(await readFile(path, "utf8"), "");
        });
    });

    it("is healthy up to three poll intervals and unhealthy after", () => {
        const now = 10 * 60 * MINUTE;
        const limit = STALE_AFTER_INTERVALS * MINUTE;
        assert.equal(STALE_AFTER_INTERVALS, 3);
        assert.deepEqual(heartbeatStatus(now - 10_000, now, MINUTE), { healthy: true, ageMs: 10_000 });
        assert.equal(heartbeatStatus(now - limit, now, MINUTE).healthy, true, "exactly 3 intervals is still healthy");
        const stale = heartbeatStatus(now - limit - 1, now, MINUTE);
        assert.equal(stale.healthy, false);
        assert.match((stale as { reason: string }).reason, /more than 3 poll intervals \(180s\)/);
    });

    it("is unhealthy when no tick has finished yet", () => {
        const status = heartbeatStatus(null, Date.now(), MINUTE);
        assert.equal(status.healthy, false);
        assert.match((status as { reason: string }).reason, /no heartbeat file yet/);
    });

    it("reads POLL_INTERVAL_SECONDS like the keeper, defaulting to 60s", () => {
        assert.equal(pollIntervalMsFromEnv({}), 60_000);
        assert.equal(pollIntervalMsFromEnv({ POLL_INTERVAL_SECONDS: "15" }), 15_000);
        assert.equal(pollIntervalMsFromEnv({ POLL_INTERVAL_SECONDS: "nope" }), 60_000);
    });

    it("checkHeartbeat judges the file named by the environment", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "heartbeat");
            const env = { KEEPER_HEARTBEAT_PATH: path, POLL_INTERVAL_SECONDS: "10" };
            const now = Date.now();
            assert.equal((await checkHeartbeat(env, now)).healthy, false, "missing file");
            await touchHeartbeat(path, new Date(now - 20_000));
            assert.equal((await checkHeartbeat(env, now)).healthy, true, "20s old, limit 30s");
            await utimes(path, new Date(now - 31_000), new Date(now - 31_000));
            assert.equal((await checkHeartbeat(env, now)).healthy, false, "31s old, limit 30s");
            assert.equal((await checkHeartbeat({}, now)).healthy, false, "not configured");
        });
    });
});

describe("healthcheck entry point (#167)", () => {
    const run = promisify(execFile);
    const script = join(import.meta.dirname, "healthcheck.ts");

    async function exitCode(env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string }> {
        try {
            const { stdout } = await run(process.execPath, ["--import", "tsx", script], {
                env: { ...process.env, ...env },
                timeout: 30_000,
            });
            return { code: 0, stdout };
        } catch (err) {
            const e = err as { code: number; stdout: string };
            return { code: e.code, stdout: e.stdout };
        }
    }

    it("exits 0 for a fresh heartbeat and 1 for a stale one", async () => {
        await withTempDir(async (dir) => {
            const path = join(dir, "heartbeat");
            await touchHeartbeat(path);
            const fresh = await exitCode({ KEEPER_HEARTBEAT_PATH: path, POLL_INTERVAL_SECONDS: "60" });
            assert.equal(fresh.code, 0, fresh.stdout);
            assert.match(fresh.stdout, /^healthy/);

            const old = new Date(Date.now() - 10 * MINUTE);
            await utimes(path, old, old);
            const stale = await exitCode({ KEEPER_HEARTBEAT_PATH: path, POLL_INTERVAL_SECONDS: "60" });
            assert.equal(stale.code, 1, stale.stdout);
            assert.match(stale.stdout, /^unhealthy: last tick finished \d+s ago/);
        });
    });
});
