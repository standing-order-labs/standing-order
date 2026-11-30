export interface Config {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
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
  return {
    rpcUrl: required(env, "STELLAR_RPC_URL"),
    networkPassphrase: required(env, "NETWORK_PASSPHRASE"),
    contractId: required(env, "CONTRACT_ID"),
    keeperSecret: required(env, "KEEPER_SECRET"),
    pollIntervalMs: positiveInt(env, "POLL_INTERVAL_SECONDS", 60) * 1000,
    maxChargesPerTick: positiveInt(env, "MAX_CHARGES_PER_TICK", 25),
    dryRun: (env["DRY_RUN"] ?? "false").trim().toLowerCase() === "true",
  };
}
