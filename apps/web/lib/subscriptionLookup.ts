import {
  Account,
  BASE_FEE,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  type xdr,
} from "@stellar/stellar-sdk";

/** Where read-only calls go. Same variables as the rest of the web app. */
export interface LookupNetwork {
  contractId: string;
  rpcUrl: string;
  networkPassphrase: string;
}

export function lookupNetwork(contractId: string): LookupNetwork {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";
  const networkPassphrase =
    process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE?.trim() || "Test SDF Network ; September 2015";
  return { contractId, rpcUrl, networkPassphrase };
}

/**
 * Simulation needs a source account to shape the envelope but never checks
 * that it exists, so a well-known placeholder works and nothing is signed.
 */
const READ_ONLY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Contract error codes this page explains (contracts/subscription-manager/src/errors.rs). */
const PLAN_NOT_FOUND = 3;
const SUBSCRIPTION_NOT_FOUND = 5;

export type SubscriptionStatus = "Active" | "Due" | "Cancelled";

export interface SubscriptionView {
  id: bigint;
  planId: bigint;
  subscriber: string;
  token: string;
  amount: bigint;
  periodSecs: bigint;
  planActive: boolean;
  /** Ledger timestamp (seconds) from which the next charge may be pulled. */
  nextCharge: bigint;
  charges: number;
  status: SubscriptionStatus;
  /** What the contract's `is_due` says right now. */
  due: boolean;
}

export type LookupErrorKind = "invalid" | "not-found" | "network" | "config";

export class LookupError extends Error {
  constructor(
    readonly kind: LookupErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "LookupError";
  }
}

const U64_MAX = BigInt("18446744073709551615");

/** Parses user input as a subscription id (a positive u64), or throws `invalid`. */
export function parseSubscriptionId(input: string): bigint {
  const trimmed = input.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new LookupError("invalid", "Enter a subscription id: a whole number such as 1.");
  }
  const id = BigInt(trimmed);
  if (id === BigInt(0)) {
    throw new LookupError("invalid", "Subscription ids start at 1.");
  }
  if (id > U64_MAX) {
    throw new LookupError("invalid", "That number is too large to be a subscription id.");
  }
  return id;
}

/** Soroban unit enums decode as `["Active"]`; older SDKs give `"Active"`. */
export function enumTag(value: unknown): string {
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  if (typeof value === "string") return value;
  return String(value);
}

function contractErrorCode(message: string): number | null {
  const match = /Error\(Contract, #(\d+)\)/.exec(message);
  return match ? Number(match[1]) : null;
}

async function read<T>(net: LookupNetwork, method: string, args: xdr.ScVal[]): Promise<T> {
  const server = new rpc.Server(net.rpcUrl, { allowHttp: net.rpcUrl.startsWith("http://") });
  const tx = new TransactionBuilder(new Account(READ_ONLY_SOURCE, "0"), {
    fee: BASE_FEE,
    networkPassphrase: net.networkPassphrase,
  })
    .addOperation(new Contract(net.contractId).call(method, ...args))
    .setTimeout(30)
    .build();

  let sim: rpc.Api.SimulateTransactionResponse;
  try {
    sim = await server.simulateTransaction(tx);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "no response";
    throw new LookupError("network", `Could not reach the Stellar RPC at ${net.rpcUrl} (${detail}).`);
  }
  if (rpc.Api.isSimulationError(sim)) {
    const code = contractErrorCode(sim.error);
    if (code === SUBSCRIPTION_NOT_FOUND || code === PLAN_NOT_FOUND) {
      throw new LookupError("not-found", "No subscription with that id exists on this contract.");
    }
    throw new LookupError("network", `The contract call ${method} failed: ${sim.error}`);
  }
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    throw new LookupError("network", `The contract call ${method} returned no result.`);
  }
  return scValToNative(sim.result.retval) as T;
}

interface RawSubscription {
  plan_id: bigint;
  subscriber: string;
  next_charge: bigint;
  charges: number;
  status: unknown;
}

interface RawPlan {
  token: string;
  amount: bigint;
  period: bigint;
  active: boolean;
}

/**
 * Reads a subscription, its plan and `is_due` with simulated, read-only
 * calls. Nothing is signed or submitted. Uses only views every deployed
 * version has (`get_subscription`, `get_plan`, `is_due`).
 */
export async function lookupSubscription(net: LookupNetwork, id: bigint): Promise<SubscriptionView> {
  if (!net.contractId) {
    throw new LookupError("config", "This site has no contract configured (NEXT_PUBLIC_CONTRACT_ID).");
  }
  const idArg = nativeToScVal(id, { type: "u64" });
  const sub = await read<RawSubscription>(net, "get_subscription", [idArg]);
  const [plan, due] = await Promise.all([
    read<RawPlan>(net, "get_plan", [nativeToScVal(sub.plan_id, { type: "u64" })]),
    read<boolean>(net, "is_due", [idArg]),
  ]);
  const stored = enumTag(sub.status);
  const status: SubscriptionStatus = stored === "Cancelled" ? "Cancelled" : due ? "Due" : "Active";
  return {
    id,
    planId: BigInt(sub.plan_id),
    subscriber: sub.subscriber,
    token: plan.token,
    amount: BigInt(plan.amount),
    periodSecs: BigInt(plan.period),
    planActive: plan.active,
    nextCharge: BigInt(sub.next_charge),
    charges: Number(sub.charges),
    status,
    due,
  };
}

/** Formats a raw token amount with the 7 decimals Stellar assets use. */
export function formatAmount(raw: bigint, decimals = 7): string {
  const negative = raw < BigInt(0);
  const abs = negative ? -raw : raw;
  const base = BigInt(10) ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** "1 hour", "30 days", "1 day 2 hours", falling back to seconds. */
export function formatPeriod(secs: bigint): string {
  // BigInt(...) rather than literals: tsconfig targets ES2017.
  const units: [bigint, string][] = [
    [BigInt(86400), "day"],
    [BigInt(3600), "hour"],
    [BigInt(60), "minute"],
  ];
  const parts: string[] = [];
  let rest = secs;
  for (const [size, name] of units) {
    const n = rest / size;
    if (n > BigInt(0)) {
      parts.push(`${n} ${name}${n === BigInt(1) ? "" : "s"}`);
      rest %= size;
    }
  }
  if (rest > BigInt(0) || parts.length === 0) parts.push(`${rest} second${rest === BigInt(1) ? "" : "s"}`);
  return parts.slice(0, 2).join(" ");
}
