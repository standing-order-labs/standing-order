import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createLogger, isEnabled, parseLogLevel, type Level } from "./logger.js";

function captured(level: Level) {
  const lines: { level: Level; msg: string }[] = [];
  const log = createLogger(level, (lvl, line) => lines.push({ level: lvl, msg: JSON.parse(line).msg }));
  return { log, lines };
}

describe("LOG_LEVEL (#161)", () => {
  it("defaults to info and accepts each level in any case", () => {
    assert.equal(parseLogLevel(undefined), "info");
    assert.equal(parseLogLevel(""), "info");
    assert.equal(parseLogLevel(" DEBUG "), "debug");
    for (const level of ["debug", "info", "warn", "error"] as const) assert.equal(parseLogLevel(level), level);
  });

  it("rejects invalid values, naming the choices", () => {
    for (const bad of ["verbose", "trace", "2"]) {
      assert.throws(() => parseLogLevel(bad), /LOG_LEVEL must be one of debug, info, warn, error/);
    }
  });

  it("suppresses messages below the level", () => {
    const expected: Record<Level, string[]> = {
      debug: ["d", "i", "w", "e"],
      info: ["i", "w", "e"],
      warn: ["w", "e"],
      error: ["e"],
    };
    for (const [level, msgs] of Object.entries(expected) as [Level, string[]][]) {
      const { log, lines } = captured(level);
      log.debug("d");
      log.info("i");
      log.warn("w");
      log.error("e");
      assert.deepEqual(lines.map((l) => l.msg), msgs, level);
    }
    assert.equal(isEnabled("debug", "info"), false);
    assert.equal(isEnabled("error", "warn"), true);
  });

  it("the level can be changed after creation", () => {
    const { log, lines } = captured("info");
    log.debug("hidden");
    log.level = "debug";
    log.debug("shown");
    assert.deepEqual(lines.map((l) => l.msg), ["shown"]);
  });
});
