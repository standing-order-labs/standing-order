import type { TickResult } from "./keeper.js";

/**
 * The `--once --json-summary` line (#160): the tick result as one line of JSON,
 * printed last so a wrapper can read it with `tail -n 1`. When the tick
 * failed there is no result, so `ok` is false and `error` says why.
 */
export function formatSummary(result: TickResult | null, error?: string): string {
    const body = result ? { ok: error === undefined, ...result } : { ok: false };
    return JSON.stringify(error === undefined ? body : { ...body, error });
}
