import { promises as fs } from "node:fs";
import { dirname } from "node:path";

/**
 * Liveness signal for orchestrators (#167). After every tick, successful or
 * not, the keeper sets the heartbeat file's modification time to now; a
 * health check (`healthcheck.ts`, the Docker `HEALTHCHECK`) reports unhealthy
 * once it is older than three poll intervals, i.e. the loop is stuck.
 *
 * Enabled by `KEEPER_HEARTBEAT_PATH`; unset means no heartbeat is written.
 */
export function heartbeatPath(env: NodeJS.ProcessEnv = process.env): string | null {
    return env["KEEPER_HEARTBEAT_PATH"]?.trim() || null;
}

/** Creates the file if needed and sets its modification time to `now`. */
export async function touchHeartbeat(path: string | null, now: Date = new Date()): Promise<void> {
    if (!path) return;
    await fs.mkdir(dirname(path), { recursive: true });
    const handle = await fs.open(path, "a");
    await handle.close();
    await fs.utimes(path, now, now);
}

/** A heartbeat older than this many poll intervals means the keeper is stuck. */
export const STALE_AFTER_INTERVALS = 3;

export type HeartbeatStatus = { healthy: true; ageMs: number } | { healthy: false; reason: string };

/** Judges a heartbeat by its modification time (`null` = the file is missing). */
export function heartbeatStatus(mtimeMs: number | null, nowMs: number, pollIntervalMs: number): HeartbeatStatus {
    if (mtimeMs === null) {
        return { healthy: false, reason: "no heartbeat file yet: the keeper has not finished a tick" };
    }
    const ageMs = Math.max(0, nowMs - mtimeMs);
    const limitMs = STALE_AFTER_INTERVALS * pollIntervalMs;
    if (ageMs > limitMs) {
        return {
            healthy: false,
            reason: `last tick finished ${Math.round(ageMs / 1000)}s ago, more than ${STALE_AFTER_INTERVALS} poll intervals (${limitMs / 1000}s)`,
        };
    }
    return { healthy: true, ageMs };
}

/** Reads the poll interval the same way `loadConfig` does (seconds, default 60). */
export function pollIntervalMsFromEnv(env: NodeJS.ProcessEnv = process.env): number {
    const raw = env["POLL_INTERVAL_SECONDS"]?.trim();
    const seconds = raw ? Number(raw) : 60;
    return Number.isInteger(seconds) && seconds > 0 ? seconds * 1000 : 60_000;
}

/** Checks the heartbeat file named by the environment. */
export async function checkHeartbeat(
    env: NodeJS.ProcessEnv = process.env,
    nowMs: number = Date.now(),
): Promise<HeartbeatStatus> {
    const path = heartbeatPath(env);
    if (!path) return { healthy: false, reason: "KEEPER_HEARTBEAT_PATH is not set" };
    let mtimeMs: number | null = null;
    try {
        mtimeMs = (await fs.stat(path)).mtimeMs;
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    return heartbeatStatus(mtimeMs, nowMs, pollIntervalMsFromEnv(env));
}
