// Allowance + subscribe helper (#188).
//
// `subscribe` pulls the first period at once and `charge` pulls every later
// one with `transfer_from`, so the subscriber must first approve the contract
// to spend from their token balance. This module computes that allowance and
// its expiry and builds both transactions.
//
// It returns the two steps separately on purpose: if the contract ever gets a
// combined "approve and subscribe" entry point, `prepareSubscribe` can return
// a single step and callers that loop over `steps` keep working.
import { contract, nativeToScVal, rpc, Address } from "@stellar/stellar-sdk";
import type { Client } from "./generated/index.js";
import { toNamedError } from "./errors.js";

/** Average ledger close time on Stellar, in seconds. */
export const LEDGER_SECONDS = 5;

/**
 * Extra ledgers added on top of the time the allowance must cover. About one
 * day: keeps the allowance valid if ledgers close faster than average or the
 * last charge lands late (charges are permissionless and keeper-driven).
 */
export const DEFAULT_SAFETY_MARGIN_LEDGERS = 17_280;

/**
 * Upper bound for an allowance's expiration ledger, relative to the current
 * ledger. Token contracts reject an expiry past the network's maximum entry
 * TTL (about 180 days on mainnet); staying under it avoids that failure.
 */
export const MAX_ALLOWANCE_LEDGERS = 3_000_000;

export interface AllowancePlan {
  /** Total the contract may pull: `amount × periods`. */
  amount: bigint;
  /** Ledger after which the allowance lapses. */
  expirationLedger: number;
  /** `true` if the expiry was capped at {@link MAX_ALLOWANCE_LEDGERS}. */
  capped: boolean;
}

/**
 * Compute the allowance for `periods` charges of `amount`, each `periodSecs`
 * apart, starting at `currentLedger`.
 *
 * The expiry covers `periods × periodSecs` seconds at {@link LEDGER_SECONDS}
 * per ledger, plus `safetyMarginLedgers`, capped at {@link MAX_ALLOWANCE_LEDGERS}.
 */
export function computeAllowance(
  amount: bigint,
  periodSecs: bigint,
  periods: number,
  currentLedger: number,
  safetyMarginLedgers = DEFAULT_SAFETY_MARGIN_LEDGERS,
): AllowancePlan {
  if (!Number.isInteger(periods) || periods < 1) throw new RangeError("periods must be a positive integer");
  if (amount <= 0n) throw new RangeError("amount must be positive");
  const coverLedgers = Number((periodSecs * BigInt(periods)) / BigInt(LEDGER_SECONDS)) + safetyMarginLedgers;
  const capped = coverLedgers > MAX_ALLOWANCE_LEDGERS;
  return {
    amount: amount * BigInt(periods),
    expirationLedger: currentLedger + Math.min(coverLedgers, MAX_ALLOWANCE_LEDGERS),
    capped,
  };
}

export interface PrepareSubscribeOptions {
  /** A client for the subscription manager that signs as the subscriber. */
  client: Client;
  /** Subscriber address (`G...`); must match the client's signer. */
  subscriber: string;
  planId: bigint;
  /** Number of periods the allowance should cover (including the first). */
  periods: number;
  /** Defaults to {@link DEFAULT_SAFETY_MARGIN_LEDGERS}. */
  safetyMarginLedgers?: number;
}

export interface PreparedSubscribe {
  planId: bigint;
  token: string;
  allowance: AllowancePlan;
  /**
   * In order: the token `approve`, then `subscribe`. Send `approve` first;
   * `subscribe` is unsimulated, so call its `simulate()` before signing it.
   */
  steps: [contract.AssembledTransaction<null>, contract.AssembledTransaction<unknown>];
  /** Sends both steps in order and returns the new subscription id. */
  signAndSend(): Promise<bigint>;
}

/**
 * Build the token `approve` and the `subscribe` call for `planId`.
 *
 * Reads the plan for its token and amount, and the RPC server for the
 * current ledger. Contract errors are thrown as `StandingOrderError`.
 */
export async function prepareSubscribe(opts: PrepareSubscribeOptions): Promise<PreparedSubscribe> {
  const { client, subscriber, planId, periods } = opts;
  const o = client.options;
  const planResult = (await client.get_plan({ plan_id: planId })).result;
  if (planResult.isErr()) throw toNamedError(planResult.unwrapErr());
  const plan = planResult.unwrap();

  const server = new rpc.Server(o.rpcUrl, { allowHttp: o.allowHttp });
  const { sequence } = await server.getLatestLedger();
  const allowance = computeAllowance(plan.amount, plan.period, periods, sequence, opts.safetyMarginLedgers);

  const approve = await contract.AssembledTransaction.build<null>({
    ...o,
    contractId: plan.token,
    method: "approve",
    args: [
      new Address(subscriber).toScVal(),
      new Address(o.contractId).toScVal(),
      nativeToScVal(allowance.amount, { type: "i128" }),
      nativeToScVal(allowance.expirationLedger, { type: "u32" }),
    ],
    parseResultXdr: () => null,
  });

  // Not simulated yet: until `approve` lands, simulation would fail with
  // PaymentFailed. Call `steps[1].simulate()` after the approve is confirmed.
  const subscribe = await client.subscribe({ subscriber, plan_id: planId }, { simulate: false });

  return {
    planId,
    token: plan.token,
    allowance,
    steps: [approve, subscribe],
    async signAndSend() {
      try {
        await approve.signAndSend();
        // Re-simulate: the first simulation ran before the allowance existed.
        const fresh = await client.subscribe({ subscriber, plan_id: planId });
        const result = (await fresh.signAndSend()).result;
        if (result.isErr()) throw toNamedError(result.unwrapErr());
        return result.unwrap();
      } catch (err) {
        throw toNamedError(err);
      }
    },
  };
}
