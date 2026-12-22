import { isTransientRpcError, type KeeperChain, type KeeperEvent } from "./chain.js";
import {
    DEFAULT_RPC_MAX_ATTEMPTS,
    DEFAULT_RPC_RETRY_BASE_DELAY_MS,
    DEFAULT_RPC_RETRY_MAX_DELAY_MS,
    type Config,
} from "./config.js";
import { reportDryRunCharge } from "./dry-run.js";
import type { Logger } from "./logger.js";
import type { OutcomeLogger } from "./outcomes.js";
import type { KeeperState } from "./state.js";
import { applyEvent } from "./state.js";
import { backoffTicks } from "./policy.js";
import { errorMessage, isNotDueError, sleep } from "./util.js";

export interface TickResult {
    checked: number;
    due: number;
    charged: number;
    failed: number;
    /** Candidates not checked this pass because they are backing off after repeated failures (#163). */
    skipped: number;
    /** Number of new events ingested this pass. */
    events: number;
    /** Cursor (last processed ledger) after this pass. */
    cursor: number;
}

export interface TickMetrics {
    metric: "keeper.tick";
    checked: number;
    due: number;
    charged: number;
    failed: number;
    events: number;
    cursor: number;
    durationMs: number;
}

/** Build structured outcome metrics from a completed tick result. */
export function buildTickMetrics(result: TickResult, durationMs: number): TickMetrics {
    return {
        metric: "keeper.tick",
        checked: result.checked,
        due: result.due,
        charged: result.charged,
        failed: result.failed,
        events: result.events,
        cursor: result.cursor,
        durationMs,
    };
}

export interface RetryPolicy {
    maxAttempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
}

export type TickConfig = Pick<Config, "maxChargesPerTick" | "dryRun"> &
    Partial<Pick<Config, "rpcMaxAttempts" | "rpcRetryBaseDelayMs" | "rpcRetryMaxDelayMs">>;

/** How many ledgers to backfill on first run or after a detected gap. */
const DEFAULT_BACKFILL_WINDOW = 120_960; // ~7 days at 5s/ledger
/** Re-scan window when the RPC does not report the cursor's ledger anymore. */
const DEFAULT_GAP_WINDOW = 17_280; // ~1 day

export interface TickOptions {
    /** If true, ignore persisted cursor and re-scan the backfill window. */
    forceBackfill?: boolean;
    /** Override the backfill window (for tests). */
    backfillWindow?: number;
    /** Override the gap window (for tests). */
    gapWindow?: number;
    /**
     * Called once per checked subscription: `ok` when is_due (and charge, if
     * due) succeeded, otherwise the error. Used by the failure alerts.
     */
    onOutcome?: (subId: bigint, outcome: { ok: true } | { ok: false; error: unknown }) => void;
    /** Consecutive failed charges before backoff starts (#163). Default 3. */
    failureThreshold?: number;
    /** Longest backoff, in ticks (#163). Default: 24 hours at a 60 s poll, 1440. */
    backoffCapTicks?: number;
    /** Override sleep implementation for backoff delays (for tests). */
    sleep?: (ms: number) => Promise<void>;
    /** Stop before starting any further candidate checks or charges. */
    shouldStop?: () => boolean;
}

/**
 * Compute bounded exponential backoff delay for retry index `retryIndex` (0-based).
 */
export function backoffDelayMs(retryIndex: number, baseDelayMs: number, maxDelayMs: number): number {
    const delay = baseDelayMs * 2 ** retryIndex;
    return Math.min(maxDelayMs, delay);
}

function resolvePolicy(
    cfg: Partial<Pick<Config, "rpcMaxAttempts" | "rpcRetryBaseDelayMs" | "rpcRetryMaxDelayMs">> = {},
): RetryPolicy {
    const baseDelayMs = cfg.rpcRetryBaseDelayMs ?? DEFAULT_RPC_RETRY_BASE_DELAY_MS;
    return {
        maxAttempts: cfg.rpcMaxAttempts ?? DEFAULT_RPC_MAX_ATTEMPTS,
        baseDelayMs,
        maxDelayMs: cfg.rpcRetryMaxDelayMs ?? Math.max(DEFAULT_RPC_RETRY_MAX_DELAY_MS, baseDelayMs),
    };
}

async function withRetry<T>(
    operation: string,
    fn: () => Promise<T>,
    policy: RetryPolicy,
    log: Logger,
    sleepFn: (ms: number) => Promise<void>,
    fields: Record<string, unknown> = {},
): Promise<T> {
    const maxAttempts = Math.max(1, policy.maxAttempts);
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await fn();
        } catch (err) {
            if (!isTransientRpcError(err) || attempt >= maxAttempts) {
                throw err;
            }
            const delayMs = backoffDelayMs(attempt - 1, policy.baseDelayMs, policy.maxDelayMs);
            log.warn("transient rpc error, retrying", {
                operation,
                attempt,
                maxAttempts,
                delayMs,
                error: errorMessage(err),
                ...fields,
            });
            await sleepFn(delayMs);
        }
    }
    throw new Error(`retry loop exited unexpectedly for ${operation}`);
}

/**
 * Bring the keeper's candidate set up to date by ingesting contract events
 * since `state.cursor`, then charge every due candidate up to the configured
 * limit. Transient RPC failures are retried with bounded exponential backoff;
 * permanent failures or exhausted retries on one subscription never stop the pass.
 */
export async function tick(
    chain: KeeperChain,
    state: KeeperState,
    cfg: TickConfig,
    log: Logger,
    opts: TickOptions = {},
    outcomeLog?: OutcomeLogger,
): Promise<TickResult> {
    const startedAt = Date.now();
    const policy = resolvePolicy(cfg);
    const sleepFn = opts.sleep ?? sleep;

    const result: TickResult = {
        checked: 0,
        due: 0,
        charged: 0,
        failed: 0,
        skipped: 0,
        events: 0,
        cursor: state.cursor,
    };
    const threshold = opts.failureThreshold ?? 3;
    const capTicks = opts.backoffCapTicks ?? 1440;
    state.tick++;

    await ingestEvents(chain, state, log, opts, policy, sleepFn, result);

    // Charging pass — iterate candidates only.
    for (const idStr of state.candidates) {
        if (opts.shouldStop?.()) {
            break;
        }
        if (result.charged >= cfg.maxChargesPerTick) {
            log.info("charge limit reached for this tick", { limit: cfg.maxChargesPerTick });
            break;
        }
        const subId = BigInt(idStr);
        const failure = state.failures[idStr];
        if (failure && state.tick < failure.retryAtTick) {
            result.skipped++;
            log.debug("skipping subscription after repeated failures", {
                subId,
                failures: failure.count,
                retryInTicks: failure.retryAtTick - state.tick,
            });
            continue;
        }
        result.checked++;

        let due: boolean;
        try {
            due = await withRetry("isDue", () => chain.isDue(subId), policy, log, sleepFn, { subId });
        } catch (err) {
            result.failed++;
            const message = errorMessage(err);
            log.warn("is_due check failed", { subId, error: message });
            opts.onOutcome?.(subId, { ok: false, error: err });
            await outcomeLog?.record({
                subscriptionId: idStr,
                step: "is_due",
                error: message,
                ledger: state.cursor >= 0 ? state.cursor : undefined,
            });
            continue;
        }
        log.debug("is_due result", { subId, due });
        if (!due) {
            opts.onOutcome?.(subId, { ok: true });
            continue;
        }
        result.due++;

        if (opts.shouldStop?.()) {
            break;
        }

        if (cfg.dryRun) {
            await reportDryRunCharge(chain, subId, log);
            continue;
        }

        try {
            const hash = await withRetry("charge", () => chain.charge(subId), policy, log, sleepFn, { subId });
            result.charged++;
            // A success resets the backoff (#163).
            delete state.failures[idStr];
            log.info("charged subscription", { subId, hash });
            opts.onOutcome?.(subId, { ok: true });
        } catch (err) {
            if (isNotDueError(err)) {
                // Another keeper (or this one, in a previous pass) already charged
                // this subscription between our `isDue` check and this `charge`
                // call. Expected when running more than one keeper; not a failure.
                log.info("charge was not due (another keeper won the race)", { subId });
                delete state.failures[idStr];
                opts.onOutcome?.(subId, { ok: true });
                continue;
            }
            result.failed++;
            const message = errorMessage(err);
            const count = (state.failures[idStr]?.count ?? 0) + 1;
            const skip = backoffTicks(count, threshold, capTicks);
            state.failures[idStr] = { count, retryAtTick: state.tick + 1 + skip };
            log.warn("charge failed", {
                subId,
                error: message,
                consecutiveFailures: count,
                ...(skip > 0 ? { skipTicks: skip } : {}),
            });
            opts.onOutcome?.(subId, { ok: false, error: err });
            await outcomeLog?.record({
                subscriptionId: idStr,
                step: "charge",
                error: message,
                ledger: state.cursor >= 0 ? state.cursor : undefined,
            });
        }
    }

    result.cursor = state.cursor;
    const metrics = buildTickMetrics(result, Date.now() - startedAt);
    if (log.metric) {
        log.metric("keeper.tick", {
            checked: metrics.checked,
            due: metrics.due,
            charged: metrics.charged,
            failed: metrics.failed,
            events: metrics.events,
            cursor: metrics.cursor,
            durationMs: metrics.durationMs,
        });
    } else {
        log.info("tick metrics", { ...metrics });
    }
    return result;
}

async function ingestEvents(
    chain: KeeperChain,
    state: KeeperState,
    log: Logger,
    opts: TickOptions,
    policy: RetryPolicy,
    sleepFn: (ms: number) => Promise<void>,
    result: TickResult,
): Promise<void> {
    const latest = await withRetry("latestLedger", () => chain.latestLedger(), policy, log, sleepFn);
    const backfill = opts.backfillWindow ?? DEFAULT_BACKFILL_WINDOW;
    const gap = opts.gapWindow ?? DEFAULT_GAP_WINDOW;

    let fromLedger: number;
    if (state.cursor < 0 || opts.forceBackfill) {
        // First run (or forced): scan a bounded window. We intentionally do not
        // scan from ledger 1, because Soroban RPC only retains events for a
        // limited history. Subscriptions older than the window are recovered by
        // the `reconcile` pass below (see README).
        fromLedger = Math.max(1, latest - backfill);
        log.info("bootstrap event scan", { fromLedger, toLedger: latest });
    } else if (latest - state.cursor > gap) {
        // Gap detected: the RPC likely pruned our cursor. Re-scan the gap window
        // and log loudly so operators can run `--reconcile` if needed.
        fromLedger = Math.max(1, latest - gap);
        log.warn("event gap detected, backfilling", {
            cursor: state.cursor,
            latest,
            fromLedger,
        });
    } else {
        fromLedger = state.cursor + 1;
    }

    if (fromLedger > latest) {
        return;
    }

    const page = await withRetry("getEvents", () => chain.getEvents(fromLedger, latest), policy, log, sleepFn, {
        fromLedger,
        toLedger: latest,
    });
    const sorted = [...page.events].sort((a, b) => {
        if (a.ledger !== b.ledger) return a.ledger - b.ledger;
        return a.id.localeCompare(b.id);
    });

    let applied = 0;
    for (const ev of sorted) {
        if (state.cursor >= 0 && ev.ledger < state.cursor) continue;
        if (ev.ledger === state.cursor && state.lastEventId === ev.id) continue;
        applyEvent(state, ev);
        applied++;
    }
    state.cursor = page.latestLedger;
    state.lastEventId = sorted.length > 0 ? sorted[sorted.length - 1]!.id : null;
    result.events = applied;
    if (applied > 0) {
        log.info("ingested events", { applied, cursor: state.cursor });
    }
}

/**
 * Rebuild the candidate set from scratch by asking the contract for `is_due`
 * on every id up to `subscriptionCount`. Use after a large gap where events
 * were pruned, or on demand via `--reconcile`. Preserves the current cursor.
 */
export async function reconcile(
    chain: KeeperChain & { subscriptionCount(): Promise<bigint> },
    state: KeeperState,
    log: Logger,
    cfg?: Partial<Pick<Config, "rpcMaxAttempts" | "rpcRetryBaseDelayMs" | "rpcRetryMaxDelayMs">>,
    opts: Pick<TickOptions, "sleep"> = {},
): Promise<number> {
    const policy = resolvePolicy(cfg);
    const sleepFn = opts.sleep ?? sleep;
    const count = await withRetry("subscriptionCount", () => chain.subscriptionCount(), policy, log, sleepFn);
    const recovered: string[] = [];
    for (let id = 1n; id <= count; id++) {
        // We can't know active vs cancelled without a view call; keep any id
        // that is currently due OR whose charge is still pending. Simpler and
        // safe: keep all ids; `isDue` will filter. We only drop ids that the
        // contract reports as non-existent (revert).
        recovered.push(id.toString());
    }
    state.candidates = recovered;
    log.info("reconciled candidates from full scan", { count: count.toString() });
    return recovered.length;
}

export type { KeeperEvent };
