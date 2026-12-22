import { redactSecrets } from "./util.js";

export type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

export const LOG_LEVELS: readonly Level[] = ["debug", "info", "warn", "error"];

export interface Logger {
    debug(msg: string, fields?: Fields): void;
    info(msg: string, fields?: Fields): void;
    warn(msg: string, fields?: Fields): void;
    error(msg: string, fields?: Fields): void;
    metric?(name: string, fields?: Fields): void;
}

const REDACTED = "[redacted]";

// Any key whose name contains one of these substrings (case-insensitive) is
// treated as sensitive regardless of its value's shape.
const SENSITIVE_KEY_PATTERN = /secret|seed|private/i;

function replacer(key: string, value: unknown): unknown {
    if (typeof value === "bigint") {
        return value.toString();
    }
    if (SENSITIVE_KEY_PATTERN.test(key)) {
        return REDACTED;
    }
    if (typeof value === "string") {
        return redactSecrets(value);
    }
    return value;
}

function serialize(payload: Record<string, unknown>): string {
    return JSON.stringify(payload, replacer);
}

/** Parse LOG_LEVEL. Empty or unset is `info`; anything else unknown throws. */
export function parseLogLevel(raw: string | undefined): Level {
    const value = (raw ?? "").trim().toLowerCase();
    if (value === "") return "info";
    if ((LOG_LEVELS as readonly string[]).includes(value)) return value as Level;
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}, got "${raw}"`);
}

/** Whether a message at `level` is printed when the logger is set to `threshold`. */
export function isEnabled(level: Level, threshold: Level): boolean {
    return LOG_LEVELS.indexOf(level) >= LOG_LEVELS.indexOf(threshold);
}

/** Where a formatted line goes; `error` lines go to stderr. */
export type Sink = (level: Level, line: string) => void;

const consoleSink: Sink = (level, line) => {
    if (level === "error") console.error(line);
    else console.log(line);
};

/** A JSON-lines logger that drops messages below `threshold`. */
export function createLogger(threshold: Level = "info", sink: Sink = consoleSink): Logger & { level: Level } {
    const state = { level: threshold };
    const emit = (level: Level, msg: string, fields: Fields = {}): void => {
        if (!isEnabled(level, state.level)) return;
        sink(level, serialize({ time: new Date().toISOString(), level, msg, ...fields }));
    };
    // Metrics are info-level lines, so LOG_LEVEL applies to them too.
    const emitMetric = (name: string, fields: Fields = {}): void => {
        if (!isEnabled("info", state.level)) return;
        sink(
            "info",
            serialize({ time: new Date().toISOString(), level: "info", kind: "metric", metric: name, ...fields }),
        );
    };
    return {
        get level() {
            return state.level;
        },
        set level(next: Level) {
            state.level = next;
        },
        debug: (msg, fields) => emit("debug", msg, fields),
        info: (msg, fields) => emit("info", msg, fields),
        warn: (msg, fields) => emit("warn", msg, fields),
        error: (msg, fields) => emit("error", msg, fields),
        metric: (name, fields) => emitMetric(name, fields),
    };
}

/** The process logger. `index.ts` sets its level from LOG_LEVEL at startup. */
export const logger = createLogger("info");
