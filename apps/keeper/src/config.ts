import { BASE_FEE, StrKey } from "@stellar/stellar-sdk";
import { contractIdsFromEnv } from "./contracts.js";
import { parseLogLevel, type Level } from "./logger.js";
import { MAX_JITTER_PERCENT } from "./policy.js";
import { errorMessage } from "./util.js";

export const DEFAULT_HEALTH_HOST = "127.0.0.1";
export const DEFAULT_HEALTH_PORT = 8080;
export const DEFAULT_RPC_MAX_ATTEMPTS = 4;
export const DEFAULT_RPC_RETRY_BASE_DELAY_MS = 500;
export const DEFAULT_RPC_RETRY_MAX_DELAY_MS = 5000;

export interface Config {
    rpcUrl: string;
    networkPassphrase: string;
    /** First (or only) contract id; see `contractIds`. */
    contractId: string;
    /** Every contract this keeper serves: `CONTRACT_IDS`, or `[CONTRACT_ID]`. */
    contractIds: string[];
    /** True when `CONTRACT_IDS` was used: each contract gets its own state file. */
    perContractState: boolean;
    keeperSecret: string;
    pollIntervalMs: number;
    maxChargesPerTick: number;
    shutdownGraceSeconds: number;
    dryRun: boolean;
    /** Path to append one JSON line per failed is_due/charge. Unset disables logging entirely. */
    outcomeLogPath?: string;
    /** Sign each outcome line with KEEPER_SECRET so it can be verified offline. */
    outcomeLogSign: boolean;
    /** Fee in stroops for every transaction the keeper builds. */
    feeStroops: number;
    /** Transaction validity window, in seconds, passed to `setTimeout`. */
    txTimeoutSeconds: number;
    /** Randomize each sleep by up to this percentage, 0-50 (#162). */
    pollJitterPercent: number;
    /** Consecutive failed charges before a subscription backs off (#163). */
    failureThreshold: number;
    healthHost: string;
    healthPort: number;
    rpcMaxAttempts: number;
    rpcRetryBaseDelayMs: number;
    rpcRetryMaxDelayMs: number;
    /** Warn when the keeper account holds less than this many XLM (#158). */
    minBalanceXlm: number;
    /** Lowest log level printed (#161). */
    logLevel: Level;
}

export interface StartupSummary {
    network: "public" | "testnet" | "custom";
    contractId: string;
    pollIntervalSeconds: number;
    chargeLimit: number;
    dryRun: boolean;
    statePath: string;
}

export function createStartupSummary(cfg: Config, statePath: string): StartupSummary {
    const network =
        cfg.networkPassphrase === "Public Global Stellar Network ; September 2015"
            ? "public"
            : cfg.networkPassphrase === "Test SDF Network ; September 2015"
              ? "testnet"
              : "custom";

    return {
        network,
        contractId: cfg.contractId,
        pollIntervalSeconds: cfg.pollIntervalMs / 1000,
        chargeLimit: cfg.maxChargesPerTick,
        dryRun: cfg.dryRun,
        statePath,
    };
}

/** A setting the keeper cannot run with; `--once` exits 2 on it (#159). */
export class ConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ConfigError";
    }
}

function required(env: NodeJS.ProcessEnv, name: string): string {
    const value = env[name];
    if (value === undefined || value.trim() === "") {
        throw new ConfigError(`Missing required environment variable ${name}`);
    }
    return value.trim();
}

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
    const raw = env[name];
    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new ConfigError(`${name} must be a positive integer, got "${raw}"`);
    }
    return parsed;
}

function intInRange(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
    const raw = env[name];
    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        throw new ConfigError(`${name} must be an integer from ${min} to ${max}, got "${raw}"`);
    }
    return parsed;
}

function positiveNumber(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
    const raw = env[name];
    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
        throw new ConfigError(`${name} must be a non-negative number, got "${raw}"`);
    }
    return parsed;
}

function portInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
    const raw = env[name];
    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        throw new ConfigError(`${name} must be an integer between 0 and 65535, got "${raw}"`);
    }
    return parsed;
}

/** Run a parser from another module, reporting its failure as a `ConfigError`. */
function configValue<T>(parse: () => T): T {
    try {
        return parse();
    } catch (err) {
        throw new ConfigError(errorMessage(err));
    }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
    const contractIds = configValue(() => contractIdsFromEnv(env));
    const contractId = contractIds[0]!;

    const keeperSecret = required(env, "KEEPER_SECRET");
    if (!StrKey.isValidEd25519SecretSeed(keeperSecret)) {
        throw new ConfigError("KEEPER_SECRET is not a valid secret key");
    }

    const rawHealthHost = env["HEALTH_HOST"]?.trim();
    const healthHost = rawHealthHost && rawHealthHost.length > 0 ? rawHealthHost : DEFAULT_HEALTH_HOST;
    const rpcMaxAttempts = positiveInt(env, "RPC_MAX_ATTEMPTS", DEFAULT_RPC_MAX_ATTEMPTS);
    const rpcRetryBaseDelayMs = positiveInt(env, "RPC_RETRY_BASE_DELAY_MS", DEFAULT_RPC_RETRY_BASE_DELAY_MS);
    const maxDelayFallback = Math.max(DEFAULT_RPC_RETRY_MAX_DELAY_MS, rpcRetryBaseDelayMs);
    const rpcRetryMaxDelayMs = positiveInt(env, "RPC_RETRY_MAX_DELAY_MS", maxDelayFallback);
    if (rpcRetryMaxDelayMs < rpcRetryBaseDelayMs) {
        throw new ConfigError(
            `RPC_RETRY_MAX_DELAY_MS (${rpcRetryMaxDelayMs}) must be >= RPC_RETRY_BASE_DELAY_MS (${rpcRetryBaseDelayMs})`,
        );
    }

    const outcomeLogPath = env["OUTCOME_LOG_PATH"]?.trim();

    return {
        rpcUrl: required(env, "STELLAR_RPC_URL"),
        networkPassphrase: required(env, "NETWORK_PASSPHRASE"),
        contractId,
        contractIds,
        perContractState: Boolean(env["CONTRACT_IDS"]?.trim()),
        keeperSecret,
        pollIntervalMs: positiveInt(env, "POLL_INTERVAL_SECONDS", 60) * 1000,
        maxChargesPerTick: positiveInt(env, "MAX_CHARGES_PER_TICK", 25),
        shutdownGraceSeconds: positiveInt(env, "SHUTDOWN_GRACE_SECONDS", 30),
        dryRun: (env["DRY_RUN"] ?? "false").trim().toLowerCase() === "true",
        outcomeLogPath: outcomeLogPath && outcomeLogPath !== "" ? outcomeLogPath : undefined,
        outcomeLogSign: (env["OUTCOME_LOG_SIGN"] ?? "false").trim().toLowerCase() === "true",
        feeStroops: positiveInt(env, "FEE_STROOPS", Number(BASE_FEE)),
        txTimeoutSeconds: positiveInt(env, "TX_TIMEOUT_SECONDS", 30),
        pollJitterPercent: intInRange(env, "POLL_JITTER_PERCENT", 0, 0, MAX_JITTER_PERCENT),
        failureThreshold: positiveInt(env, "FAILURE_THRESHOLD", 3),
        minBalanceXlm: positiveNumber(env, "MIN_BALANCE_XLM", 5),
        logLevel: configValue(() => parseLogLevel(env["LOG_LEVEL"])),
        healthHost,
        healthPort: portInt(env, "HEALTH_PORT", DEFAULT_HEALTH_PORT),
        rpcMaxAttempts,
        rpcRetryBaseDelayMs,
        rpcRetryMaxDelayMs,
    };
}
