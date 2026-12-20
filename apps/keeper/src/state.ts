import { promises as fs } from "node:fs";
import { dirname } from "node:path";

/**
 * Durable keeper state. Persisted as JSON so restarts resume exactly where
 * the previous process stopped ingesting events.
 *
 * - `cursor`: last fully processed ledger. Events with `ledger <= cursor`
 *   are never re-applied. `lastEventId` disambiguates multiple events in the
 *   same ledger.
 * - `candidates`: subscription ids the keeper believes are Active. Kept in
 *   sync from contract events; `reconcile` can rebuild it from `isDue`.
 */
export interface KeeperState {
  /** Highest ledger fully processed. -1 means "never ingested". */
  cursor: number;
  /** Last event id processed in `cursor`, for same-ledger dedupe. */
  lastEventId: string | null;
  /** Active subscription ids, as decimal strings (JSON-safe). */
  candidates: string[];
  /**
   * Plan of each candidate, from its `subscribed` event (#164), so a
   * `plan_deactivated` event can prune that plan's subscriptions. Ids
   * subscribed before this field existed have no entry and are left to
   * `is_due`, as before.
   */
  plans: Record<string, string>;
  /** Consecutive failed charges per subscription id (#163). Absent means none. */
  failures: Record<string, FailureRecord>;
  /** Ticks run so far; backoff is measured in ticks (#163). */
  tick: number;
}

export interface FailureRecord {
  /** Consecutive failed charges. */
  count: number;
  /** Skip this id until `state.tick` reaches this value. */
  retryAtTick: number;
}

export const EMPTY_STATE: KeeperState = {
  cursor: -1,
  lastEventId: null,
  candidates: [],
  plans: {},
  failures: {},
  tick: 0,
};

/** A fresh empty state (the constant's maps must not be shared). */
export function emptyState(): KeeperState {
  return { ...EMPTY_STATE, candidates: [], plans: {}, failures: {} };
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function invalidState(path: string, err: unknown): Error {
  const reason = err instanceof Error ? err.message : String(err);
  return new Error(
    `Invalid keeper state file ${path}: ${reason}. Delete the file to start fresh.`,
    { cause: err },
  );
}

export async function loadState(path: string): Promise<KeeperState> {
  let raw: string;
  try {
    raw = await fs.readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return emptyState();
    }
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw invalidState(path, err);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw invalidState(path, new Error("the file does not contain a JSON object"));
  }
  const state = parsed as Partial<KeeperState>;
  return {
    cursor: typeof state.cursor === "number" ? state.cursor : -1,
    lastEventId: typeof state.lastEventId === "string" ? state.lastEventId : null,
    candidates: Array.isArray(state.candidates)
      ? state.candidates.filter((c): c is string => typeof c === "string")
      : [],
    // Files written before #163/#164 have none of these: start them empty.
    plans: isRecord(state.plans)
      ? Object.fromEntries(Object.entries(state.plans).filter(([, v]) => typeof v === "string")) as Record<string, string>
      : {},
    failures: isRecord(state.failures)
      ? (Object.fromEntries(
          Object.entries(state.failures).filter(
            ([, v]) => isRecord(v) && typeof v["count"] === "number" && typeof v["retryAtTick"] === "number",
          ),
        ) as Record<string, FailureRecord>)
      : {},
    tick: typeof state.tick === "number" && state.tick >= 0 ? state.tick : 0,
  };
}

/** Remove everything the state holds about a subscription id (#164). */
export function forget(state: KeeperState, subId: string): void {
  state.candidates = state.candidates.filter((c) => c !== subId);
  delete state.plans[subId];
  delete state.failures[subId];
}

export async function saveState(path: string, state: KeeperState): Promise<void> {
  await fs.mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state, null, 2), "utf8");
  await fs.rename(tmp, path);
}

/**
 * Apply one event to the state. Idempotent by design.
 *
 * Finished subscriptions are pruned as soon as they are observed (#164): a
 * cancel removes its id, and a plan deactivation removes every subscription
 * recorded under that plan, along with their failure counters. Nothing is
 * kept as a tombstone, so the file stays bounded by the number of live
 * subscriptions. A resubscribe gets a new id and is added like any other.
 */
export function applyEvent(state: KeeperState, ev: { name: string; subId?: bigint; planId?: bigint }): void {
  switch (ev.name) {
    case "subscribed": {
      if (ev.subId === undefined) break;
      const id = ev.subId.toString();
      if (!state.candidates.includes(id)) state.candidates.push(id);
      if (ev.planId !== undefined) state.plans[id] = ev.planId.toString();
      break;
    }
    case "cancelled":
      if (ev.subId !== undefined) forget(state, ev.subId.toString());
      break;
    case "plan_deactivated": {
      if (ev.planId === undefined) break;
      const plan = ev.planId.toString();
      for (const [id, p] of Object.entries(state.plans)) {
        if (p === plan) forget(state, id);
      }
      break;
    }
    case "charged":
      // Still active; nothing to change.
      break;
    default:
      break;
  }
}
