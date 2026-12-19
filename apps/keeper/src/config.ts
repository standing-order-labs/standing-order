import { StrKey } from "@stellar/stellar-sdk";

export interface Config {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
  keeperSecret: string;
  pollIntervalMs: number;
  maxChargesPerTick: number;
  dryRun: boolean;
  /** Path to append one JSON line per failed is_due/charge. Unset disables logging entirely. */
  outcomeLogPath?: string;
  /** Sign each outcome line with KEEPER_SECRET so it can be verified offline. */
  outcomeLogSign: boolean;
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

  const outcomeLogPath = env["OUTCOME_LOG_PATH"]?.trim();

  return {
    rpcUrl: required(env, "STELLAR_RPC_URL"),
    networkPassphrase: required(env, "NETWORK_PASSPHRASE"),
    contractId,
    keeperSecret,
    pollIntervalMs: positiveInt(env, "POLL_INTERVAL_SECONDS", 60) * 1000,
    maxChargesPerTick: positiveInt(env, "MAX_CHARGES_PER_TICK", 25),
    dryRun: (env["DRY_RUN"] ?? "false").trim().toLowerCase() === "true",
    outcomeLogPath: outcomeLogPath && outcomeLogPath !== "" ? outcomeLogPath : undefined,
    outcomeLogSign: (env["OUTCOME_LOG_SIGN"] ?? "false").trim().toLowerCase() === "true",
  };
}
