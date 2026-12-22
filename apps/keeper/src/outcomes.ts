import { appendFile, readFile } from "node:fs/promises";
import { Keypair } from "@stellar/stellar-sdk";
import type { Config } from "./config.js";

export type OutcomeStep = "is_due" | "charge";

export interface OutcomeEntry {
    time: string;
    subscriptionId: string;
    step: OutcomeStep;
    error: string;
    /** Ledger sequence at the time of the failure, when known. */
    ledger?: number;
}

export interface OutcomeLogger {
    record(entry: Omit<OutcomeEntry, "time">): Promise<void>;
}

/**
 * The exact fields a signature covers, in a fixed order, regardless of what
 * else a parsed log line might carry (`signature`, `publicKey`, or fields
 * added later). Verification recomputes this same string from a parsed line
 * before checking the signature, so mutating any of these five fields is
 * what "tampered" means for this log.
 */
function canonicalPayload(entry: OutcomeEntry): string {
    return JSON.stringify({
        time: entry.time,
        subscriptionId: entry.subscriptionId,
        step: entry.step,
        error: entry.error,
        ledger: entry.ledger ?? null,
    });
}

/**
 * With `cfg.outcomeLogPath` unset, returns `undefined` and nothing is ever
 * opened or written. The keeper's own `KEEPER_SECRET` is reused for signing
 * (no separate key is introduced); it is read once, here, to derive a
 * `Keypair`, and is never written to the log file or included in any error
 * this module raises.
 */
export function createOutcomeLogger(
    cfg: Pick<Config, "outcomeLogPath" | "outcomeLogSign" | "keeperSecret">,
): OutcomeLogger | undefined {
    if (!cfg.outcomeLogPath) {
        return undefined;
    }
    const path = cfg.outcomeLogPath;
    const keypair = cfg.outcomeLogSign ? Keypair.fromSecret(cfg.keeperSecret) : undefined;

    return {
        async record(partial) {
            const entry: OutcomeEntry = { time: new Date().toISOString(), ...partial };
            const line = keypair
                ? JSON.stringify({
                      time: entry.time,
                      subscriptionId: entry.subscriptionId,
                      step: entry.step,
                      error: entry.error,
                      ledger: entry.ledger ?? null,
                      signature: Buffer.from(keypair.sign(Buffer.from(canonicalPayload(entry), "utf8"))).toString(
                          "base64",
                      ),
                      publicKey: keypair.publicKey(),
                  })
                : JSON.stringify({
                      time: entry.time,
                      subscriptionId: entry.subscriptionId,
                      step: entry.step,
                      error: entry.error,
                      ledger: entry.ledger ?? null,
                  });
            await appendFile(path, line + "\n", "utf8");
        },
    };
}

export interface VerifyFailure {
    line: number;
    reason: string;
}

export interface VerifyResult {
    ok: boolean;
    totalLines: number;
    verifiedLines: number;
    failures: VerifyFailure[];
}

/**
 * Checks every signed line in an outcome log offline: each line's signature
 * is recomputed from its own `time`/`subscriptionId`/`step`/`error`/`ledger`
 * fields (ignoring `signature`/`publicKey` and anything else in the line) and
 * compared against the embedded `signature` and `publicKey`. A line with no
 * `signature`/`publicKey` (written with `OUTCOME_LOG_SIGN` off) is counted
 * but not verified, since there is nothing to check.
 *
 * This proves only that whoever holds the private key for `publicKey`
 * produced this exact line at some point; see the limits documented in
 * `README.md` and `docs/THREAT_MODEL.md`.
 */
export async function verifyOutcomeLog(path: string): Promise<VerifyResult> {
    const raw = await readFile(path, "utf8");
    const lines = raw.split("\n").filter((l) => l.trim() !== "");
    const failures: VerifyFailure[] = [];
    let verifiedLines = 0;

    lines.forEach((raw, index) => {
        const lineNo = index + 1;
        let parsed: Record<string, unknown>;
        try {
            parsed = JSON.parse(raw);
        } catch {
            failures.push({ line: lineNo, reason: "not valid JSON" });
            return;
        }
        const { signature, publicKey } = parsed as { signature?: unknown; publicKey?: unknown };
        if (signature === undefined && publicKey === undefined) {
            // Written with signing off; nothing to verify.
            return;
        }
        if (typeof signature !== "string" || typeof publicKey !== "string") {
            failures.push({ line: lineNo, reason: "has a signature or publicKey field of the wrong type" });
            return;
        }
        const entry: OutcomeEntry = {
            time: String(parsed["time"] ?? ""),
            subscriptionId: String(parsed["subscriptionId"] ?? ""),
            step: (parsed["step"] as OutcomeStep) ?? "is_due",
            error: String(parsed["error"] ?? ""),
            ledger: typeof parsed["ledger"] === "number" ? (parsed["ledger"] as number) : undefined,
        };
        const payload = Buffer.from(canonicalPayload(entry), "utf8");
        const sigBytes = Buffer.from(signature, "base64");
        let valid: boolean;
        try {
            valid = Keypair.fromPublicKey(publicKey).verify(payload, sigBytes);
        } catch {
            valid = false;
        }
        if (!valid) {
            failures.push({ line: lineNo, reason: "signature does not match the line's own fields" });
            return;
        }
        verifiedLines++;
    });

    return {
        ok: failures.length === 0,
        totalLines: lines.length,
        verifiedLines,
        failures,
    };
}
