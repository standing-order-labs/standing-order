import { StrKey } from "@stellar/stellar-sdk";
import { contractIdsFromEnv } from "./contracts.js";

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

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const contractIds = contractIdsFromEnv(env);
  const contractId = contractIds[0]!;

  const keeperSecret = required(env, "KEEPER_SECRET");
  if (!StrKey.isValidEd25519SecretSeed(keeperSecret)) {
    throw new Error("KEEPER_SECRET is not a valid secret key");
  }

  return {
    rpcUrl: required(env, "STELLAR_RPC_URL"),
    networkPassphrase: required(env, "NETWORK_PASSPHRASE"),
    contractId,
    contractIds,
    perContractState: Boolean(env["CONTRACT_IDS"]?.trim()),
    keeperSecret,
    pollIntervalMs: positiveInt(env, "POLL_INTERVAL_SECONDS", 60) * 1000,
    maxChargesPerTick: positiveInt(env, "MAX_CHARGES_PER_TICK", 25),
    dryRun: (env["DRY_RUN"] ?? "false").trim().toLowerCase() === "true",
  };
}
