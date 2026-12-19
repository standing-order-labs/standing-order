import { redactSecrets } from "./util.js";

type Level = "info" | "warn" | "error";
type Fields = Record<string, unknown>;

export interface Logger {
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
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

function emit(level: Level, msg: string, fields: Fields = {}): void {
  const line = JSON.stringify(
    { time: new Date().toISOString(), level, msg: redactSecrets(msg), ...fields },
    replacer,
  );
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger: Logger = {
  info: (msg, fields) => emit("info", msg, fields),
  warn: (msg, fields) => emit("warn", msg, fields),
  error: (msg, fields) => emit("error", msg, fields),
};
