type Level = "info" | "warn" | "error";
type Fields = Record<string, unknown>;

export interface Logger {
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

export const logger: Logger = {
  info: (msg, fields) => emit("info", msg, fields),
  warn: (msg, fields) => emit("warn", msg, fields),
  error: (msg, fields) => emit("error", msg, fields),
};
