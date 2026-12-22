import { StrKey } from "@stellar/stellar-sdk";
import { parseLogLevel, type Level } from "./logger.js";

export const DEFAULT_HEALTH_HOST = "127.0.0.1";
export const DEFAULT_HEALTH_PORT = 8080;
export const DEFAULT_RPC_MAX_ATTEMPTS = 4;
export const DEFAULT_RPC_RETRY_BASE_DELAY_MS = 500;
export const DEFAULT_RPC_RETRY_MAX_DELAY_MS = 5000;

export interface Config {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
  keeperSecret: string;
  pollIntervalMs: number;
  maxChargesPerTick: number;
  shutdownGraceSeconds: number;
  dryRun: boolean;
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
  const network = cfg.networkPassphrase === "Public Global Stellar Network ; September 2015"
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

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`Missing required environment variable ${name}`);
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
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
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
    throw new Error(`${name} must be a non-negative number, got "${raw}"`);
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
    throw new Error(`${name} must be an integer between 0 and 65535, got "${raw}"`);
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const contractId = required(env, "CONTRACT_ID");
  if (!StrKey.isValidContract(contractId)) {
    throw new Error(`${contractId} is not a valid CONTRACT_ID (expected a C... contract address)`);
  }

  const keeperSecret = required(env, "KEEPER_SECRET");
  if (!StrKey.isValidEd25519SecretSeed(keeperSecret)) {
    throw new Error("KEEPER_SECRET is not a valid secret key");
  }

  const rawHealthHost = env["HEALTH_HOST"]?.trim();
  const healthHost = rawHealthHost && rawHealthHost.length > 0 ? rawHealthHost : DEFAULT_HEALTH_HOST;
  const rpcMaxAttempts = positiveInt(env, "RPC_MAX_ATTEMPTS", DEFAULT_RPC_MAX_ATTEMPTS);
  const rpcRetryBaseDelayMs = positiveInt(
    env,
    "RPC_RETRY_BASE_DELAY_MS",
    DEFAULT_RPC_RETRY_BASE_DELAY_MS,
  );
  const maxDelayFallback = Math.max(DEFAULT_RPC_RETRY_MAX_DELAY_MS, rpcRetryBaseDelayMs);
  const rpcRetryMaxDelayMs = positiveInt(env, "RPC_RETRY_MAX_DELAY_MS", maxDelayFallback);
  if (rpcRetryMaxDelayMs < rpcRetryBaseDelayMs) {
    throw new Error(
      `RPC_RETRY_MAX_DELAY_MS (${rpcRetryMaxDelayMs}) must be >= RPC_RETRY_BASE_DELAY_MS (${rpcRetryBaseDelayMs})`,
    );
  }

  return {
    rpcUrl: required(env, "STELLAR_RPC_URL"),
    networkPassphrase: required(env, "NETWORK_PASSPHRASE"),
    contractId,
    keeperSecret,
    pollIntervalMs: positiveInt(env, "POLL_INTERVAL_SECONDS", 60) * 1000,
    maxChargesPerTick: positiveInt(env, "MAX_CHARGES_PER_TICK", 25),
    shutdownGraceSeconds: positiveInt(env, "SHUTDOWN_GRACE_SECONDS", 30),
    dryRun: (env["DRY_RUN"] ?? "false").trim().toLowerCase() === "true",
    minBalanceXlm: positiveNumber(env, "MIN_BALANCE_XLM", 5),
    logLevel: parseLogLevel(env["LOG_LEVEL"]),
    healthHost,
    healthPort: portInt(env, "HEALTH_PORT", DEFAULT_HEALTH_PORT),
    rpcMaxAttempts,
    rpcRetryBaseDelayMs,
    rpcRetryMaxDelayMs,
  };
}
