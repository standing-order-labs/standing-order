import { StrKey } from "@stellar/stellar-sdk";

export interface Config {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
  keeperSecret: string;
  pollIntervalMs: number;
  pollJitterPercent: number;
  maxChargesPerTick: number;
  dryRun: boolean;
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

const MAX_TIMEOUT_MS = 2_147_483_647;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const contractId = required(env, "CONTRACT_ID");
  if (!StrKey.isValidContract(contractId)) {
    throw new Error(`${contractId} is not a valid CONTRACT_ID (expected a C... contract address)`);
  }

  const keeperSecret = required(env, "KEEPER_SECRET");
  if (!StrKey.isValidEd25519SecretSeed(keeperSecret)) {
    throw new Error("KEEPER_SECRET is not a valid secret key");
  }

  const pollIntervalMs = positiveInt(env, "POLL_INTERVAL_SECONDS", 60) * 1000;
  const jitter = env["POLL_JITTER_PERCENT"]?.trim() || "0";
  const pollJitterPercent = Number(jitter);
  if (!/^\d+$/.test(jitter) || pollJitterPercent > 50) {
    throw new Error("POLL_JITTER_PERCENT must be an integer between 0 and 50");
  }
  if (pollIntervalMs * (1 + pollJitterPercent / 100) > MAX_TIMEOUT_MS) {
    throw new Error("POLL_INTERVAL_SECONDS including jitter exceeds the maximum timer delay");
  }

  return {
    rpcUrl: required(env, "STELLAR_RPC_URL"),
    networkPassphrase: required(env, "NETWORK_PASSPHRASE"),
    contractId,
    keeperSecret,
    pollIntervalMs,
    pollJitterPercent,
    maxChargesPerTick: positiveInt(env, "MAX_CHARGES_PER_TICK", 25),
    dryRun: (env["DRY_RUN"] ?? "false").trim().toLowerCase() === "true",
  };
}
