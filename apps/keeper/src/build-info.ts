import { readFileSync } from "node:fs";

/** Which build is running, for the startup log (#174). */
export interface BuildInfo {
    /** `version` from apps/keeper/package.json. */
    version: string;
    /** `GIT_COMMIT` from the environment (e.g. a Docker build argument), when set. */
    commit?: string;
}

/**
 * Reads `version` from the keeper's package.json. The file sits one level
 * above both `src/` (tsx) and `dist/` (built), and the Docker image copies it.
 * Returns "unknown" rather than failing startup if it can't be read.
 */
export function readPackageVersion(packageJsonUrl: URL = new URL("../package.json", import.meta.url)): string {
    try {
        const { version } = JSON.parse(readFileSync(packageJsonUrl, "utf8")) as { version?: unknown };
        return typeof version === "string" && version.trim() !== "" ? version.trim() : "unknown";
    } catch {
        return "unknown";
    }
}

/**
 * `GIT_COMMIT`, trimmed. Only a plain revision string is accepted (hex hash,
 * tag or branch-like name, at most 64 characters), so an unexpected value
 * can't inject anything into the log line; anything else is ignored.
 */
export function gitCommitFromEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
    const raw = env["GIT_COMMIT"]?.trim();
    if (!raw) return undefined;
    return /^[0-9A-Za-z][0-9A-Za-z._/-]{0,63}$/.test(raw) ? raw : undefined;
}

export function buildInfo(env: NodeJS.ProcessEnv = process.env, version: string = readPackageVersion()): BuildInfo {
    const commit = gitCommitFromEnv(env);
    return commit ? { version, commit } : { version };
}

/** Fields for the startup log: `{ version }`, plus `commit` when known. */
export function buildInfoFields(info: BuildInfo): Record<string, string> {
    return info.commit ? { version: info.version, commit: info.commit } : { version: info.version };
}

/** One-line form, e.g. `0.1.0 (3f9c2ab)` or `0.1.0`. */
export function formatBuildInfo(info: BuildInfo): string {
    return info.commit ? `${info.version} (${info.commit})` : info.version;
}
