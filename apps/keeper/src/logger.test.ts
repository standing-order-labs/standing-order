import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createLogger, isEnabled, logger, parseLogLevel, type Level } from "./logger.js";
import { errorMessage } from "./util.js";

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
            assert.deepEqual(
                lines.map((l) => l.msg),
                msgs,
                level,
            );
        }
        assert.equal(isEnabled("debug", "info"), false);
        assert.equal(isEnabled("error", "warn"), true);
    });

    it("the level can be changed after creation", () => {
        const { log, lines } = captured("info");
        log.debug("hidden");
        log.level = "debug";
        log.debug("shown");
        assert.deepEqual(
            lines.map((l) => l.msg),
            ["shown"],
        );
    });
});

const SECRET = "S" + "A".repeat(55);

function capturedConsole(method: "log" | "error", fn: () => void): string {
    const calls: unknown[][] = [];
    const spy = mock.method(console, method, (...args: unknown[]) => {
        calls.push(args);
    });
    try {
        fn();
    } finally {
        spy.mock.restore();
    }
    assert.equal(calls.length, 1);
    return String(calls[0][0]);
}

describe("logger redaction", () => {
    it("redacts values under keys containing secret, seed or private", () => {
        const line = capturedConsole("log", () =>
            logger.info("loaded config", {
                KEEPER_SECRET: "topsecretvalue",
                seedPhrase: "abandon abandon abandon",
                privateKey: "deadbeef",
            }),
        );
        const parsed = JSON.parse(line);
        assert.equal(parsed.KEEPER_SECRET, "[redacted]");
        assert.equal(parsed.seedPhrase, "[redacted]");
        assert.equal(parsed.privateKey, "[redacted]");
    });

    it("redacts secret-shaped string values regardless of key name", () => {
        const line = capturedConsole("log", () => logger.info("signed", { signer: SECRET }));
        const parsed = JSON.parse(line);
        assert.equal(parsed.signer, "[redacted]");
    });

    it("redacts secrets nested inside objects", () => {
        const line = capturedConsole("log", () =>
            logger.info("submitted", {
                tx: { envelope: { KEEPER_SECRET: SECRET }, hash: "abc123" },
            }),
        );
        const parsed = JSON.parse(line);
        assert.equal(parsed.tx.envelope.KEEPER_SECRET, "[redacted]");
        assert.equal(parsed.tx.hash, "abc123");
    });

    it("redacts a secret-shaped substring embedded in an error message", () => {
        const err = new Error(`submission failed for source account using seed ${SECRET} in envelope`);
        const line = capturedConsole("error", () => logger.error("charge failed", { error: errorMessage(err) }));
        const parsed = JSON.parse(line);
        assert.ok(!parsed.error.includes(SECRET));
        assert.ok(parsed.error.includes("[redacted]"));
        assert.ok(parsed.error.includes("submission failed"));
    });

    it("leaves normal fields and bigint handling unchanged", () => {
        const line = capturedConsole("log", () => logger.info("tick", { ledger: 12345n, checked: 3, cursor: "100" }));
        const parsed = JSON.parse(line);
        assert.equal(parsed.ledger, "12345");
        assert.equal(parsed.checked, 3);
        assert.equal(parsed.cursor, "100");
    });
});
