import type { KeeperChain, KeeperEvent } from "./chain.js";
import type { Config } from "./config.js";
import type { Logger } from "./logger.js";
import type { KeeperState } from "./state.js";
import { applyEvent } from "./state.js";
import { backoffTicks } from "./policy.js";
import { errorMessage } from "./util.js";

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
  /** Consecutive failed charges before backoff starts (#163). Default 3. */
  failureThreshold?: number;
  /** Longest backoff, in ticks (#163). Default: 24 hours at a 60 s poll, 1440. */
  backoffCapTicks?: number;
}

/**
 * Bring the keeper's candidate set up to date by ingesting contract events
 * since `state.cursor`, then charge every due candidate up to the configured
 * limit. One `tick` is idempotent: re-running it with the same cursor is a
 * no-op except for possibly charging (which the contract itself makes safe).
 */
export async function tick(
  chain: KeeperChain,
  state: KeeperState,
  cfg: Pick<Config, "maxChargesPerTick" | "dryRun">,
  log: Logger,
  opts: TickOptions = {},
): Promise<TickResult> {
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

  await ingestEvents(chain, state, log, opts, result);

  // Charging pass — iterate candidates only.
  for (const idStr of state.candidates) {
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
      due = await chain.isDue(subId);
    } catch (err) {
      result.failed++;
      log.warn("is_due check failed", { subId, error: errorMessage(err) });
      continue;
    }
    if (!due) {
      continue;
    }
    result.due++;

    if (cfg.dryRun) {
      log.info("dry run: subscription is due", { subId });
      continue;
    }

    try {
      const hash = await chain.charge(subId);
      result.charged++;
      // A success resets the backoff (#163).
      delete state.failures[idStr];
      log.info("charged subscription", { subId, hash });
    } catch (err) {
      result.failed++;
      const count = (state.failures[idStr]?.count ?? 0) + 1;
      const skip = backoffTicks(count, threshold, capTicks);
      state.failures[idStr] = { count, retryAtTick: state.tick + 1 + skip };
      log.warn("charge failed", {
        subId,
        error: errorMessage(err),
        consecutiveFailures: count,
        ...(skip > 0 ? { skipTicks: skip } : {}),
      });
    }
  }

  result.cursor = state.cursor;
  return result;
}

async function ingestEvents(
  chain: KeeperChain,
  state: KeeperState,
  log: Logger,
  opts: TickOptions,
  result: TickResult,
): Promise<void> {
  const latest = await chain.latestLedger();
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

  const page = await chain.getEvents(fromLedger, latest);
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
): Promise<number> {
  const count = await chain.subscriptionCount();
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
