/*
 * Small pure policies for scheduling and reporting, kept apart from I/O so
 * they are trivial to test.
 */
import type { TickResult } from "./keeper.js";

/** Exit codes for `--once` runs (#159). */
export const EXIT_OK = 0;
/** At least one subscription could not be charged (a charge or its is_due check failed). */
export const EXIT_CHARGE_FAILED = 1;
/** Configuration was invalid; nothing was attempted. */
export const EXIT_CONFIG_ERROR = 2;

/**
 * The process exit code for a `--once` run (#159). `result` is null when the
 * pass itself failed (for example the RPC was unreachable), which counts as a
 * failure: nothing was charged.
 */
export function exitCodeFor(result: Pick<TickResult, "failed"> | null): number {
    if (result === null) return EXIT_CHARGE_FAILED;
    return result.failed > 0 ? EXIT_CHARGE_FAILED : EXIT_OK;
}

/** Largest jitter allowed, in percent (#162). */
export const MAX_JITTER_PERCENT = 50;

/**
 * The poll interval randomized by up to `percent` either way (#162), so
 * keepers started together drift apart instead of racing for the same
 * charges. `random` returns [0, 1) like Math.random and is injectable for tests.
 */
export function jitteredDelay(baseMs: number, percent: number, random: () => number = Math.random): number {
    if (percent <= 0) return baseMs;
    const spread = (Math.min(percent, MAX_JITTER_PERCENT) / 100) * baseMs;
    return Math.max(0, Math.round(baseMs + (random() * 2 - 1) * spread));
}

/** Longest backoff (#163): 24 hours. */
export const BACKOFF_CAP_MS = 24 * 60 * 60 * 1000;

/** The 24-hour cap expressed in ticks of `pollIntervalMs`. At least one tick. */
export function backoffCapTicks(pollIntervalMs: number): number {
    return Math.max(1, Math.floor(BACKOFF_CAP_MS / pollIntervalMs));
}

/**
 * How many ticks to skip a subscription after `failures` consecutive failed
 * charges (#163). Below the threshold: none. From the threshold on the skip
 * doubles each time (1, 2, 4, 8 … ticks), capped at `capTicks`.
 */
export function backoffTicks(failures: number, threshold: number, capTicks: number): number {
    if (failures < threshold) return 0;
    const exponent = failures - threshold;
    // 2 ** 31 already exceeds any sensible cap; avoid Infinity for huge counts.
    return Math.min(exponent >= 31 ? capTicks : 2 ** exponent, capTicks);
}
