type Level = "info" | "warn" | "error";
type Fields = Record<string, unknown>;

export interface Logger {
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
  metric?(name: string, fields?: Fields): void;
}

function serialize(payload: Record<string, unknown>): string {
  return JSON.stringify(payload, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
}

function emit(level: Level, msg: string, fields: Fields = {}): void {
  const line = serialize({ time: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

function emitMetric(name: string, fields: Fields = {}): void {
  const line = serialize({
    time: new Date().toISOString(),
    level: "info",
    kind: "metric",
    metric: name,
    ...fields,
  });
  console.log(line);
}

export const logger: Logger = {
  info: (msg, fields) => emit("info", msg, fields),
  warn: (msg, fields) => emit("warn", msg, fields),
  error: (msg, fields) => emit("error", msg, fields),
  metric: (name, fields) => emitMetric(name, fields),
};
