import { promises as fs } from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";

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
 * Format version written to every state file (`"version"` field).
 *
 * - 0: files written before the field existed (no `"version"`); same fields
 *   as version 1, which is what the migration relies on.
 * - 1: adds `"version"`.
 *
 * To change the format: bump this, and add a step to `MIGRATIONS` that turns
 * a version `n - 1` object into a version `n` object.
 */
export const STATE_VERSION = 1;

/** `MIGRATIONS[n]` upgrades a parsed version-`n` file to version `n + 1`. */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  0: (raw) => ({ ...raw, version: 1 }),
};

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
  const state = migrateState(path, parsed as Record<string, unknown>) as Partial<KeeperState>;
  return {
    cursor: typeof state.cursor === "number" ? state.cursor : -1,
    lastEventId: typeof state.lastEventId === "string" ? state.lastEventId : null,
    candidates: Array.isArray(state.candidates)
      ? state.candidates.filter((c): c is string => typeof c === "string")
      : [],
  };
}

/** The version a parsed state file declares; files without the field are version 0. */
function fileVersion(path: string, raw: Record<string, unknown>): number {
  if (!("version" in raw)) return 0;
  const version = raw["version"];
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
    throw invalidState(path, new Error(`"version" must be a non-negative integer, got ${JSON.stringify(version)}`));
  }
  return version;
}

/**
 * Brings a parsed state file up to `STATE_VERSION`, one step at a time.
 *
 * A file from a newer keeper is refused, not guessed at: loading fails before
 * anything is written, so the file (and its cursor) survive for the newer
 * keeper.
 */
export function migrateState(path: string, raw: Record<string, unknown>): Record<string, unknown> {
  let version = fileVersion(path, raw);
  if (version > STATE_VERSION) {
    throw new Error(
      `Keeper state file ${path} has format version ${version}, but this keeper only understands versions up to ${STATE_VERSION}. ` +
        "It was probably written by a newer keeper. Run that version, or move the file aside to start fresh; it was left unchanged.",
    );
  }
  let current = raw;
  while (version < STATE_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new Error(`No migration from keeper state version ${version}`);
    current = step(current);
    version += 1;
  }
  return current;
}

/** File operations `saveState` uses; replaceable in tests to simulate failures. */
export interface StateFs {
  writeDurably(path: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  rm(path: string): Promise<void>;
}

/** Writes `data` and flushes it to disk before returning. */
async function writeDurably(path: string, data: string): Promise<void> {
  const handle = await fs.open(path, "w", 0o600);
  try {
    await handle.writeFile(data, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

const RENAME_RETRY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);

/**
 * `rename` that retries briefly on the errors Windows returns while another
 * process (antivirus, indexer, a reader) has the target open. On Linux and
 * macOS rename is atomic and those errors aren't transient, so it fails fast.
 */
export async function renameWithRetry(
  from: string,
  to: string,
  attempts = process.platform === "win32" ? 10 : 1,
  rename: (from: string, to: string) => Promise<void> = fs.rename,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      if (attempt >= attempts || !RENAME_RETRY_CODES.has(code)) throw err;
      await new Promise((resolve) => setTimeout(resolve, attempt * 20));
    }
  }
}

export const nodeStateFs: StateFs = {
  writeDurably,
  rename: (from, to) => renameWithRetry(from, to),
  rm: (path) => fs.rm(path, { force: true }),
};

/**
 * Writes `state` atomically: the JSON goes to a uniquely named temporary file
 * in the same directory (same filesystem, so the rename can't become a copy),
 * is flushed to disk, and is then renamed over `path`. A crash or error at any
 * point leaves either the old file or the new one, never a truncated mix. On
 * an error the temporary file is removed and the error is rethrown.
 */
export async function saveState(path: string, state: KeeperState, ops: StateFs = nodeStateFs): Promise<void> {
  const dir = dirname(path);
  await fs.mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(path)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  const data = JSON.stringify({ version: STATE_VERSION, ...state }, null, 2);
  try {
    await ops.writeDurably(tmp, data);
    await ops.rename(tmp, path);
  } catch (err) {
    await ops.rm(tmp).catch(() => undefined);
    throw err;
  }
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
