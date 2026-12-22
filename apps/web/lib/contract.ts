import {
  Account,
  BASE_FEE,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { SiteConfig } from "./config";

/**
 * Soroban RPC's `simulateTransaction` does not require the source account to
 * exist or hold funds for a side-effect-free read like `get_plan`, but
 * `TransactionBuilder` still needs *an* account and sequence number to shape
 * the envelope. This placeholder (sequence `"0"`) is used whenever no wallet
 * is connected yet; once Freighter is connected, its real address is used
 * instead so the simulation reflects the account that would actually read it.
 */
const READ_ONLY_PLACEHOLDER_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export interface RawPlan {
  merchant: string;
  token: string;
  amount: bigint;
  period: bigint;
  trial_period: bigint;
  active: boolean;
  max_subscribers: number | null;
}

export interface PlanSummary {
  planId: bigint;
  token: string;
  amount: bigint;
  period: bigint;
  active: boolean;
}

function buildReadTx(config: SiteConfig, sourceAddress: string, method: string, args: xdr.ScVal[]) {
  if (!config.contractId) {
    throw new Error("NEXT_PUBLIC_CONTRACT_ID is not configured.");
  }
  const account = new Account(sourceAddress, "0");
  const contract = new Contract(config.contractId);
  return new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
}

async function simulateRead<T>(
  config: SiteConfig,
  sourceAddress: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<T> {
  const server = new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith("http://") });
  const tx = buildReadTx(config, sourceAddress, method, args);
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`simulation of ${method} failed: ${sim.error}`);
  }
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    throw new Error(`simulation of ${method} returned no result`);
  }
  return scValToNative(sim.result.retval) as T;
}

/** Mirrors the contract's `plan_count` view: the number of plans ever created. */
export async function getPlanCount(config: SiteConfig, sourceAddress?: string): Promise<bigint> {
  return simulateRead<bigint>(config, sourceAddress ?? READ_ONLY_PLACEHOLDER_ACCOUNT, "plan_count");
}

/** Mirrors the contract's `get_plan` view. Rejects if `planId` does not exist. */
export async function getPlan(
  config: SiteConfig,
  planId: bigint,
  sourceAddress?: string,
): Promise<RawPlan> {
  return simulateRead<RawPlan>(
    config,
    sourceAddress ?? READ_ONLY_PLACEHOLDER_ACCOUNT,
    "get_plan",
    [nativeToScVal(planId, { type: "u64" })],
  );
}

/** How many plans the read-only viewer fetches at most, newest first. */
export const MAX_PLANS_LISTED = 20;

/**
 * Fetches up to `MAX_PLANS_LISTED` plans, most recently created first.
 * The contract has no "list all plans" view (only per-merchant pagination via
 * `list_plans`), so this walks `plan_count` down to `get_plan` directly.
 * A single unreadable plan id does not fail the whole list.
 */
export async function listRecentPlans(config: SiteConfig, sourceAddress?: string): Promise<PlanSummary[]> {
  const count = await getPlanCount(config, sourceAddress);
  if (count <= 0n) {
    return [];
  }
  const start = count > BigInt(MAX_PLANS_LISTED) ? count - BigInt(MAX_PLANS_LISTED) + 1n : 1n;
  const ids: bigint[] = [];
  for (let id = count; id >= start; id--) {
    ids.push(id);
  }
  const settled = await Promise.allSettled(ids.map((id) => getPlan(config, id, sourceAddress)));
  const plans: PlanSummary[] = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") {
      const raw = result.value;
      plans.push({
        planId: ids[index],
        token: raw.token,
        amount: raw.amount,
        period: raw.period,
        active: raw.active,
      });
    }
  });
  return plans;
}

export interface ContractChainInfo {
  version: number | null;
  admin: string | null;
  error: string | null;
}

/**
 * Reads the deployed contract's version and admin address directly from the
 * chain via Soroban RPC simulation. Failures (no contract configured, RPC
 * unreachable, etc.) are surfaced as a message instead of throwing, so the
 * page always renders.
 */
export async function getContractChainInfo(config: SiteConfig): Promise<ContractChainInfo> {
  try {
    const [version, admin] = await Promise.all([
      simulateRead<number | bigint>(config, READ_ONLY_PLACEHOLDER_ACCOUNT, "version"),
      simulateRead<string | null>(config, READ_ONLY_PLACEHOLDER_ACCOUNT, "get_admin"),
    ]);
    return {
      version: typeof version === "number" ? version : Number(version),
      admin: admin ? String(admin) : null,
      error: null,
    };
  } catch (err) {
    return {
      version: null,
      admin: null,
      error: err instanceof Error ? err.message : "Failed to read contract state from the chain",
    };
  }
}
