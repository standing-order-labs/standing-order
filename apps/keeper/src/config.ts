import { StrKey } from "@stellar/stellar-sdk";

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
  dryRun: boolean;
  rpcMaxAttempts: number;
  rpcRetryBaseDelayMs: number;
  rpcRetryMaxDelayMs: number;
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

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const contractId = required(env, "CONTRACT_ID");
  if (!StrKey.isValidContract(contractId)) {
    throw new Error(`${contractId} is not a valid CONTRACT_ID (expected a C... contract address)`);
  }

  const keeperSecret = required(env, "KEEPER_SECRET");
  if (!StrKey.isValidEd25519SecretSeed(keeperSecret)) {
    throw new Error("KEEPER_SECRET is not a valid secret key");
  }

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
    dryRun: (env["DRY_RUN"] ?? "false").trim().toLowerCase() === "true",
    rpcMaxAttempts,
    rpcRetryBaseDelayMs,
    rpcRetryMaxDelayMs,
  };
}
