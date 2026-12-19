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
}

/**
 * On-disk format version. Bump it whenever the persisted shape changes, so
 * newer keepers can migrate older files and older keepers refuse a file they
 * would otherwise misread and overwrite.
 */
export const STATE_VERSION = 1;

export const EMPTY_STATE: KeeperState = {
  cursor: -1,
  lastEventId: null,
  candidates: [],
};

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
      return { ...EMPTY_STATE, candidates: [] };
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
  const state = parsed as Partial<KeeperState> & { version?: unknown };
  if (state.version !== undefined) {
    if (
      typeof state.version !== "number" ||
      !Number.isInteger(state.version) ||
      state.version < 1
    ) {
      throw invalidState(path, new Error("the version field is not a positive integer"));
    }
    if (state.version > STATE_VERSION) {
      throw new Error(
        `Keeper state file ${path} uses format version ${state.version}, but this keeper supports up to ${STATE_VERSION}. Upgrade the keeper; the file was left unchanged.`,
      );
    }
  }
  // Unversioned files predate the version field and have the same shape as
  // version 1, so they load as-is and are rewritten with a version on the
  // next save.
  return {
    cursor: typeof state.cursor === "number" ? state.cursor : -1,
    lastEventId: typeof state.lastEventId === "string" ? state.lastEventId : null,
    candidates: Array.isArray(state.candidates)
      ? state.candidates.filter((c): c is string => typeof c === "string")
      : [],
  };
}

export async function saveState(path: string, state: KeeperState): Promise<void> {
  await fs.mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  const data = { version: STATE_VERSION, ...state };
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tmp, path);
}

/** Apply one event to the in-memory candidate set. Idempotent by design. */
export function applyEvent(state: KeeperState, ev: { name: string; subId?: bigint; planId?: bigint }): void {
  const set = new Set(state.candidates);
  switch (ev.name) {
    case "subscribed":
      if (ev.subId !== undefined) set.add(ev.subId.toString());
      break;
    case "cancelled":
      if (ev.subId !== undefined) set.delete(ev.subId.toString());
      break;
    case "plan_deactivated":
      // A deactivated plan blocks charges; drop its subscriptions from the
      // candidate set. We don't have per-plan sub lists here, so rely on
      // `isDue` returning false on the next tick — but also prune entries
      // whose plan we can't match. Simplest correct behaviour: leave them
      // in place; `isDue` short-circuits for inactive plans. Documented in
      // README.
      break;
    case "charged":
      // Still active; nothing to change.
      break;
    default:
      break;
  }
  state.candidates = [...set];
}
