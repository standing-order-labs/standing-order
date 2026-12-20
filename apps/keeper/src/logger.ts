type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: Fields): void;
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
}

function emit(level: Level, msg: string, fields: Fields = {}): void {
  const line = JSON.stringify(
    { time: new Date().toISOString(), level, msg, ...fields },
    (_key, value) => (typeof value === "bigint" ? value.toString() : value),
  );
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

/**
 * Debug lines (for example skipped subscriptions, #163) are printed only with
 * LOG_LEVEL=debug. The full LOG_LEVEL setting is #161; this is the same
 * interface, so the two compose.
 */
const debugEnabled = (): boolean => (process.env["LOG_LEVEL"] ?? "").trim().toLowerCase() === "debug";

export const logger: Logger = {
  debug: (msg, fields) => {
    if (debugEnabled()) emit("debug", msg, fields);
  },
  info: (msg, fields) => emit("info", msg, fields),
  warn: (msg, fields) => emit("warn", msg, fields),
  error: (msg, fields) => emit("error", msg, fields),
};
