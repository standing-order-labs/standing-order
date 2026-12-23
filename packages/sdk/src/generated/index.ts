// GENERATED FILE - DO NOT EDIT.
// Produced by scripts/generate-bindings.sh with `stellar contract bindings typescript`
// (stellar 30.1.0) from contract CCBRIU3PTRLFZIE7FH2FNEW4L4TXZUIZZYDIC4WY67NT6ECLVGFOO25I on testnet.
// Regenerate instead of editing; put hand-written code in ../index.ts.

import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}


export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCBRIU3PTRLFZIE7FH2FNEW4L4TXZUIZZYDIC4WY67NT6ECLVGFOO25I",
  }
} as const


/**
 * A recurring-payment offer created by a merchant.
 */
export interface Plan {
  /**
 * `false` once the merchant deactivates the plan.
 */
active: boolean;
  /**
 * Amount charged each period, in the token's smallest unit.
 */
amount: i128;
  /**
 * Maximum number of active subscriptions the plan accepts. `None` (the
 * default) means no cap.
 */
max_subscribers: Option<u32>;
  /**
 * Account that receives every payment and manages the plan. It changes
 * only through the two-step `nominate_merchant` / `accept_merchant`
 * transfer.
 */
merchant: string;
  /**
 * Seconds between charges.
 */
period: u64;
  /**
 * SEP-41 token used for payment.
 */
token: string;
  /**
 * Free-trial length in seconds before the first charge. `0` means no
 * trial: the first period is paid on `subscribe`.
 */
trial_period: u64;
}


/**
 * A subscriber's enrolment in a plan.
 */
export interface Subscription {
  /**
 * Number of successful payments so far (including the first). Starts at
 * `0` for a subscription that begins with a free trial.
 */
charges: u32;
  /**
 * Ledger timestamp (seconds) from which the next charge may be pulled.
 */
next_charge: u64;
  plan_id: u64;
  /**
 * Stored status; due and paused states are computed by
 * `get_subscription_status`.
 */
status: SubscriptionStatus;
  subscriber: string;
}


/**
 * Outcome for one id submitted to `charge_many`.
 * 
 * `error` is `None` when the charge completed. Otherwise it contains the
 * numeric value of [`crate::Error`] that caused this item to be skipped.
 */
export interface ChargeManyResult {
  error: Option<u32>;
  sub_id: u64;
}

export type SubscriptionStatus = {tag: "Active", values: void} | {tag: "Cancelled", values: void} | {tag: "Due", values: void} | {tag: "Paused", values: void};

/**
 * Errors returned by the `subscription-manager` contract.
 */
export const Errors = {
  /**
   * Plan amount must be strictly positive.
   */
  1: {message:"InvalidAmount"},
  /**
   * Plan period is shorter than `MIN_PERIOD_SECS` or longer than
   * `MAX_PERIOD_SECS`.
   */
  2: {message:"InvalidPeriod"},
  /**
   * No plan exists with the given id.
   */
  3: {message:"PlanNotFound"},
  /**
   * The plan was deactivated by its merchant.
   */
  4: {message:"PlanInactive"},
  /**
   * The plan has reached its `max_subscribers` cap. (Code 16: codes 10-15
   * are reserved by the admin/pause work.)
   */
  16: {message:"PlanFull"},
  /**
   * No subscription exists with the given id.
   */
  5: {message:"SubscriptionNotFound"},
  /**
   * The subscription has been cancelled.
   */
  6: {message:"SubscriptionNotActive"},
  /**
   * The next charge is not due yet.
   */
  7: {message:"NotDue"},
  /**
   * The token transfer failed (usually insufficient balance or allowance).
   */
  8: {message:"PaymentFailed"},
  /**
   * The plan is already deactivated.
   */
  9: {message:"PlanAlreadyInactive"},
  /**
   * Contract admin has not been initialized. Unreachable through this
   * contract's own API now that the admin is set by the constructor at
   * deployment; kept as a defensive check in admin-gated functions.
   */
  11: {message:"AdminNotInitialized"},
  /**
   * No pending admin nomination exists.
   */
  12: {message:"NoPendingAdmin"},
  /**
   * The contract is currently paused.
   */
  13: {message:"ContractPaused"},
  /**
   * The contract is already paused.
   */
  14: {message:"AlreadyPaused"},
  /**
   * The contract is not paused.
   */
  15: {message:"NotPaused"},
  /**
   * The token is not on the allow-list, so plans cannot use it.
   */
  17: {message:"TokenNotAllowed"},
  /**
   * The token is already on the allow-list.
   */
  18: {message:"TokenAlreadyAllowed"},
  /**
   * The next charge date would be past the largest representable ledger
   * timestamp, so the schedule cannot advance. No funds move.
   */
  19: {message:"ScheduleOverflow"},
  /**
   * The subscriber already has an active subscription to this plan.
   */
  20: {message:"DuplicateActiveSubscription"},
  /**
   * The supplied batch exceeds the bounded `charge_many` or `cancel_many`
   * size.
   */
  21: {message:"BatchTooLarge"},
  /**
   * A subscription in a `cancel_many` list belongs to a different
   * subscriber than the one who signed. Nothing is cancelled.
   */
  22: {message:"SubscriberMismatch"},
  /**
   * `accept_merchant` or `cancel_merchant_nomination` was called on a plan
   * with no pending transfer.
   */
  23: {message:"NoPendingMerchant"},
  /**
   * `nominate_merchant` named the plan's current merchant.
   */
  24: {message:"NomineeIsMerchant"},
  /**
   * The plan or subscription ID counter has reached its maximum value.
   */
  25: {message:"IdExhausted"},
  /**
   * A merchant attempted to subscribe to their own plan.
   */
  26: {message:"SelfSubscription"}
}














export interface Client {
  /**
   * Construct and simulate a pause transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pause `create_plan`, `subscribe`, `charge`, `nominate_merchant` and
   * `accept_merchant`. Subscribers can still `cancel` and `cancel_many`.
   * Requires the admin's authorization.
   */
  pause: (options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a cancel transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Cancel a subscription. Requires the subscriber's authorization.
   * Subscribers should also revoke their token allowance.
   */
  cancel: ({sub_id}: {sub_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a charge transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pull the next payment for a subscription. Permissionless: anyone may call
   * it once the subscription is due. Missed periods are skipped, not back-billed.
   */
  charge: ({sub_id}: {sub_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a is_due transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * `true` if `charge(sub_id)` would pass its time and status checks right
   * now. It does not check the subscriber's balance or allowance.
   */
  is_due: ({sub_id}: {sub_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a unpause transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Resume `create_plan`, `subscribe`, and `charge`. Requires the admin's authorization.
   */
  unpause: (options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a version transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Contract version, bumped on every release.
   */
  version: (options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a get_plan transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_plan: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Plan>>>

  /**
   * Construct and simulate a get_admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_admin: (options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a is_paused transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  is_paused: (options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a subscribe transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Subscribe to a plan. Without a trial, the first period is paid immediately
   * and directly to the merchant. If the plan has a `trial_period`, nothing is
   * paid now and the first charge becomes due when the trial ends. To allow
   * later charges the subscriber must also call the token's
   * `approve(subscriber, <this contract>, amount, live_until_ledger)`.
   * 
   * Rejects `SelfSubscription` when `subscriber` is the plan's merchant.
   */
  subscribe: ({subscriber, plan_id}: {subscriber: string, plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a list_plans transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Paginated list of plan ids created by `merchant`, in creation order.
   * 
   * Uses a 0-based `start` offset and returns at most `limit` ids (both active
   * and deactivated plans are included). Returns an empty vector when the
   * merchant has no plans, `limit == 0`, or `start` is out of range.
   */
  list_plans: ({merchant, start, limit}: {merchant: string, start: u32, limit: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Array<u64>>>

  /**
   * Construct and simulate a plan_count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  plan_count: (options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a allow_token transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Add `token` to the allow-list so merchants can create plans with it.
   * Requires the admin's authorization.
   */
  allow_token: ({token}: {token: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a cancel_many transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Cancel several of `subscriber`'s subscriptions in one call, up to
   * [`MAX_CANCEL_MANY`] ids. Requires the subscriber's authorization once.
   * 
   * All or nothing: every id is checked before anything is written. If any
   * id is unknown (`SubscriptionNotFound`), belongs to another subscriber
   * (`SubscriberMismatch`), is already cancelled or appears twice in the
   * list (`SubscriptionNotActive`), no subscription is cancelled. A list
   * longer than [`MAX_CANCEL_MANY`] returns `BatchTooLarge`. An empty list
   * succeeds and changes nothing.
   * 
   * Like `cancel`, it works while the contract is paused, and each
   * cancelled subscription emits its own `Cancelled` event in list order.
   */
  cancel_many: ({subscriber, sub_ids}: {subscriber: string, sub_ids: Array<u64>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a charge_many transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Attempt to charge every supplied subscription id, up to
   * [`MAX_CHARGE_MANY`] ids. Each result is returned in input order.
   * 
   * A failed or not-due item is recorded with its contract error code and
   * does not prevent later items from being attempted. An oversized batch is
   * rejected before any item is processed.
   */
  charge_many: ({sub_ids}: {sub_ids: Array<u64>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Array<ChargeManyResult>>>>

  /**
   * Construct and simulate a create_plan transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Create a plan. Requires the merchant's authorization, and `token` must be
   * on the allow-list (see `allow_token`). Returns the plan id.
   */
  create_plan: ({merchant, token, amount, period}: {merchant: string, token: string, amount: i128, period: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a accept_admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Complete a two-step admin transfer. Requires the nominated admin's authorization.
   */
  accept_admin: (options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a disallow_token transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Remove `token` from the allow-list. New plans can no longer use it;
   * existing plans and subscriptions are not affected. Requires the
   * admin's authorization.
   */
  disallow_token: ({token}: {token: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a nominate_admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Start a two-step admin transfer by nominating `new_admin`.
   * Requires the current admin's authorization.
   */
  nominate_admin: ({new_admin}: {new_admin: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a accept_merchant transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Complete a plan transfer. Requires the nominee's authorization.
   * 
   * The nominee becomes the plan's merchant: every later `charge` and new
   * subscription pays them, and only they can manage the plan. The plan's
   * token, amount, period, trial and cap are unchanged, and existing
   * subscriptions keep their schedule. The plan moves from the previous
   * merchant's `list_plans` index to the end of the new merchant's.
   * Blocked while paused.
   */
  accept_merchant: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a deactivate_plan transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Stop a plan. No new subscriptions are accepted and existing ones can no
   * longer be charged. Requires the merchant's authorization.
   */
  deactivate_plan: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_subscription transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_subscription: ({sub_id}: {sub_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Subscription>>>

  /**
   * Construct and simulate a is_token_allowed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * `true` if plans can be created with `token`.
   */
  is_token_allowed: ({token}: {token: string}, options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a set_trial_period transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Set the free-trial length (in seconds) for new subscriptions to a plan.
   * `0` removes the trial. Subscriptions that already exist keep their
   * schedule. Requires the merchant's authorization.
   */
  set_trial_period: ({plan_id, trial_period}: {plan_id: u64, trial_period: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a bump_subscription transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Extend the TTL of a subscription and its referenced plan without modifying
   * their stored values. Permissionless: anyone (users or keepers) may call
   * it to prevent untouched entries from expiring.
   */
  bump_subscription: ({sub_id}: {sub_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_pending_admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_pending_admin: (options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a nominate_merchant transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Start a two-step transfer of a plan to `new_merchant` (see
   * `docs/adr/0009-two-step-plan-transfer.md`). Requires the current
   * merchant's authorization and an active plan. A new nomination replaces
   * any pending one, so only the latest nominee can accept. Nothing about
   * the plan changes until the nominee calls `accept_merchant`. Blocked
   * while paused.
   */
  nominate_merchant: ({plan_id, new_merchant}: {plan_id: u64, new_merchant: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a list_subscriptions transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Paginated list of subscription ids created by `subscriber` in creation order.
   * 
   * Uses a 0-based `start` offset and returns at most `limit` ids (including both
   * active and cancelled subscriptions). Returns an empty vector when the
   * subscriber has no subscriptions, `limit == 0`, or `start` is out of range.
   */
  list_subscriptions: ({subscriber, start, limit}: {subscriber: string, start: u32, limit: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Array<u64>>>

  /**
   * Construct and simulate a subscription_count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  subscription_count: (options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a set_max_subscribers transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Cap the number of active subscriptions a plan accepts. `None` removes
   * the cap. Lowering the cap below the current count never cancels anyone;
   * it only blocks new subscriptions until enough subscribers cancel.
   * Requires the merchant's authorization.
   */
  set_max_subscribers: ({plan_id, max_subscribers}: {plan_id: u64, max_subscribers: Option<u32>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_pending_merchant transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The account nominated to take over a plan, or `None` when no transfer
   * is pending or the plan does not exist.
   */
  get_pending_merchant: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a get_plan_metadata_hash transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The plan's off-chain terms hash, or `None` if the merchant has not
   * set one. Read-only.
   */
  get_plan_metadata_hash: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Buffer>>>

  /**
   * Construct and simulate a set_plan_metadata_hash transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Set (or replace) a 32-byte hash of a plan's off-chain terms document,
   * so a subscriber can check that the terms they saw are the ones the
   * merchant committed to. Purely informational: it does not affect
   * `create_plan`, `subscribe` or `charge`, and is stored separately from
   * `Plan` so existing plan storage is unaffected. Requires the plan's
   * merchant's authorization. Allowed while the contract is paused and on
   * a deactivated plan, matching `set_trial_period` and
   * `set_max_subscribers`: like those, it only changes how the plan is
   * described, not what it charges.
   */
  set_plan_metadata_hash: ({plan_id, hash}: {plan_id: u64, hash: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a active_subscriber_count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Number of `Active` subscriptions on a plan. Read-only.
   * 
   * This reads the same `ActiveSubs(plan_id)` counter that enforces
   * `max_subscribers`, so it is never a second copy that could drift.
   * `subscribe` raises it by one; `cancel` (and each id in `cancel_many`)
   * lowers it by one. Cancelled subscriptions are never counted. Charges,
   * pausing, deactivating the plan and transferring it to a new merchant
   * leave it unchanged. Returns 0 for unknown plans.
   */
  active_subscriber_count: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a get_subscription_status transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Return the current charge state of a subscription.
   * 
   * `Cancelled` reflects stored state. `Paused` means the contract is paused
   * or the plan is inactive. Otherwise, `Due` means the next charge time has
   * arrived; `Active` means it has not. This view does not change the stored
   * subscription status. Returns `SubscriptionNotFound` for an unknown id
   * and `PlanNotFound` if the subscription's plan is unavailable.
   */
  get_subscription_status: ({sub_id}: {sub_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<SubscriptionStatus>>>

  /**
   * Construct and simulate a subscribe_with_approval transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Subscribe and grant this contract the allowance for future charges in
   * one subscriber authorization tree. The first period is still paid
   * directly to the merchant (unless the plan has a free trial).
   * 
   * `allowance` is the total token amount this contract may later pull via
   * `charge`; it is not an unlimited approval. `live_until_ledger` is the
   * token allowance expiration ledger.
   * 
   * Rejects `SelfSubscription` when `subscriber` is the plan's merchant.
   */
  subscribe_with_approval: ({subscriber, plan_id, allowance, live_until_ledger}: {subscriber: string, plan_id: u64, allowance: i128, live_until_ledger: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a cancel_merchant_nomination transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Withdraw a pending plan transfer. Requires the current merchant's
   * authorization. Allowed while paused and on deactivated plans, because
   * it only removes a pending change.
   */
  cancel_merchant_nomination: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {admin}: {admin: string},
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy({admin}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAAAAAKxQYXVzZSBgY3JlYXRlX3BsYW5gLCBgc3Vic2NyaWJlYCwgYGNoYXJnZWAsIGBub21pbmF0ZV9tZXJjaGFudGAgYW5kCmBhY2NlcHRfbWVyY2hhbnRgLiBTdWJzY3JpYmVycyBjYW4gc3RpbGwgYGNhbmNlbGAgYW5kIGBjYW5jZWxfbWFueWAuClJlcXVpcmVzIHRoZSBhZG1pbidzIGF1dGhvcml6YXRpb24uAAAABXBhdXNlAAAAAAAAAAAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAHVDYW5jZWwgYSBzdWJzY3JpcHRpb24uIFJlcXVpcmVzIHRoZSBzdWJzY3JpYmVyJ3MgYXV0aG9yaXphdGlvbi4KU3Vic2NyaWJlcnMgc2hvdWxkIGFsc28gcmV2b2tlIHRoZWlyIHRva2VuIGFsbG93YW5jZS4AAAAAAAAGY2FuY2VsAAAAAAABAAAAAAAAAAZzdWJfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAJdQdWxsIHRoZSBuZXh0IHBheW1lbnQgZm9yIGEgc3Vic2NyaXB0aW9uLiBQZXJtaXNzaW9ubGVzczogYW55b25lIG1heSBjYWxsCml0IG9uY2UgdGhlIHN1YnNjcmlwdGlvbiBpcyBkdWUuIE1pc3NlZCBwZXJpb2RzIGFyZSBza2lwcGVkLCBub3QgYmFjay1iaWxsZWQuAAAAAAZjaGFyZ2UAAAAAAAEAAAAAAAAABnN1Yl9pZAAAAAAABgAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAIRgdHJ1ZWAgaWYgYGNoYXJnZShzdWJfaWQpYCB3b3VsZCBwYXNzIGl0cyB0aW1lIGFuZCBzdGF0dXMgY2hlY2tzIHJpZ2h0Cm5vdy4gSXQgZG9lcyBub3QgY2hlY2sgdGhlIHN1YnNjcmliZXIncyBiYWxhbmNlIG9yIGFsbG93YW5jZS4AAAAGaXNfZHVlAAAAAAABAAAAAAAAAAZzdWJfaWQAAAAAAAYAAAABAAAAAQ==",
        "AAAAAAAAAFRSZXN1bWUgYGNyZWF0ZV9wbGFuYCwgYHN1YnNjcmliZWAsIGFuZCBgY2hhcmdlYC4gUmVxdWlyZXMgdGhlIGFkbWluJ3MgYXV0aG9yaXphdGlvbi4AAAAHdW5wYXVzZQAAAAAAAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAACpDb250cmFjdCB2ZXJzaW9uLCBidW1wZWQgb24gZXZlcnkgcmVsZWFzZS4AAAAAAAd2ZXJzaW9uAAAAAAAAAAABAAAABA==",
        "AAAAAAAAAAAAAAAIZ2V0X3BsYW4AAAABAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAD6QAAB9AAAAAEUGxhbgAAAAM=",
        "AAAAAAAAAAAAAAAJZ2V0X2FkbWluAAAAAAAAAAAAAAEAAAPoAAAAEw==",
        "AAAAAAAAAAAAAAAJaXNfcGF1c2VkAAAAAAAAAAAAAAEAAAAB",
        "AAAAAAAAAZ5TdWJzY3JpYmUgdG8gYSBwbGFuLiBXaXRob3V0IGEgdHJpYWwsIHRoZSBmaXJzdCBwZXJpb2QgaXMgcGFpZCBpbW1lZGlhdGVseQphbmQgZGlyZWN0bHkgdG8gdGhlIG1lcmNoYW50LiBJZiB0aGUgcGxhbiBoYXMgYSBgdHJpYWxfcGVyaW9kYCwgbm90aGluZyBpcwpwYWlkIG5vdyBhbmQgdGhlIGZpcnN0IGNoYXJnZSBiZWNvbWVzIGR1ZSB3aGVuIHRoZSB0cmlhbCBlbmRzLiBUbyBhbGxvdwpsYXRlciBjaGFyZ2VzIHRoZSBzdWJzY3JpYmVyIG11c3QgYWxzbyBjYWxsIHRoZSB0b2tlbidzCmBhcHByb3ZlKHN1YnNjcmliZXIsIDx0aGlzIGNvbnRyYWN0PiwgYW1vdW50LCBsaXZlX3VudGlsX2xlZGdlcilgLgoKUmVqZWN0cyBgU2VsZlN1YnNjcmlwdGlvbmAgd2hlbiBgc3Vic2NyaWJlcmAgaXMgdGhlIHBsYW4ncyBtZXJjaGFudC4AAAAAAAlzdWJzY3JpYmUAAAAAAAACAAAAAAAAAApzdWJzY3JpYmVyAAAAAAATAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAD6QAAAAYAAAAD",
        "AAAAAAAAARdQYWdpbmF0ZWQgbGlzdCBvZiBwbGFuIGlkcyBjcmVhdGVkIGJ5IGBtZXJjaGFudGAsIGluIGNyZWF0aW9uIG9yZGVyLgoKVXNlcyBhIDAtYmFzZWQgYHN0YXJ0YCBvZmZzZXQgYW5kIHJldHVybnMgYXQgbW9zdCBgbGltaXRgIGlkcyAoYm90aCBhY3RpdmUKYW5kIGRlYWN0aXZhdGVkIHBsYW5zIGFyZSBpbmNsdWRlZCkuIFJldHVybnMgYW4gZW1wdHkgdmVjdG9yIHdoZW4gdGhlCm1lcmNoYW50IGhhcyBubyBwbGFucywgYGxpbWl0ID09IDBgLCBvciBgc3RhcnRgIGlzIG91dCBvZiByYW5nZS4AAAAACmxpc3RfcGxhbnMAAAAAAAMAAAAAAAAACG1lcmNoYW50AAAAEwAAAAAAAAAFc3RhcnQAAAAAAAAEAAAAAAAAAAVsaW1pdAAAAAAAAAQAAAABAAAD6gAAAAY=",
        "AAAAAAAAAAAAAAAKcGxhbl9jb3VudAAAAAAAAAAAAAEAAAAG",
        "AAAAAAAAAGhBZGQgYHRva2VuYCB0byB0aGUgYWxsb3ctbGlzdCBzbyBtZXJjaGFudHMgY2FuIGNyZWF0ZSBwbGFucyB3aXRoIGl0LgpSZXF1aXJlcyB0aGUgYWRtaW4ncyBhdXRob3JpemF0aW9uLgAAAAthbGxvd190b2tlbgAAAAABAAAAAAAAAAV0b2tlbgAAAAAAABMAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAotDYW5jZWwgc2V2ZXJhbCBvZiBgc3Vic2NyaWJlcmAncyBzdWJzY3JpcHRpb25zIGluIG9uZSBjYWxsLCB1cCB0bwpbYE1BWF9DQU5DRUxfTUFOWWBdIGlkcy4gUmVxdWlyZXMgdGhlIHN1YnNjcmliZXIncyBhdXRob3JpemF0aW9uIG9uY2UuCgpBbGwgb3Igbm90aGluZzogZXZlcnkgaWQgaXMgY2hlY2tlZCBiZWZvcmUgYW55dGhpbmcgaXMgd3JpdHRlbi4gSWYgYW55CmlkIGlzIHVua25vd24gKGBTdWJzY3JpcHRpb25Ob3RGb3VuZGApLCBiZWxvbmdzIHRvIGFub3RoZXIgc3Vic2NyaWJlcgooYFN1YnNjcmliZXJNaXNtYXRjaGApLCBpcyBhbHJlYWR5IGNhbmNlbGxlZCBvciBhcHBlYXJzIHR3aWNlIGluIHRoZQpsaXN0IChgU3Vic2NyaXB0aW9uTm90QWN0aXZlYCksIG5vIHN1YnNjcmlwdGlvbiBpcyBjYW5jZWxsZWQuIEEgbGlzdApsb25nZXIgdGhhbiBbYE1BWF9DQU5DRUxfTUFOWWBdIHJldHVybnMgYEJhdGNoVG9vTGFyZ2VgLiBBbiBlbXB0eSBsaXN0CnN1Y2NlZWRzIGFuZCBjaGFuZ2VzIG5vdGhpbmcuCgpMaWtlIGBjYW5jZWxgLCBpdCB3b3JrcyB3aGlsZSB0aGUgY29udHJhY3QgaXMgcGF1c2VkLCBhbmQgZWFjaApjYW5jZWxsZWQgc3Vic2NyaXB0aW9uIGVtaXRzIGl0cyBvd24gYENhbmNlbGxlZGAgZXZlbnQgaW4gbGlzdCBvcmRlci4AAAAAC2NhbmNlbF9tYW55AAAAAAIAAAAAAAAACnN1YnNjcmliZXIAAAAAABMAAAAAAAAAB3N1Yl9pZHMAAAAD6gAAAAYAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAS9BdHRlbXB0IHRvIGNoYXJnZSBldmVyeSBzdXBwbGllZCBzdWJzY3JpcHRpb24gaWQsIHVwIHRvCltgTUFYX0NIQVJHRV9NQU5ZYF0gaWRzLiBFYWNoIHJlc3VsdCBpcyByZXR1cm5lZCBpbiBpbnB1dCBvcmRlci4KCkEgZmFpbGVkIG9yIG5vdC1kdWUgaXRlbSBpcyByZWNvcmRlZCB3aXRoIGl0cyBjb250cmFjdCBlcnJvciBjb2RlIGFuZApkb2VzIG5vdCBwcmV2ZW50IGxhdGVyIGl0ZW1zIGZyb20gYmVpbmcgYXR0ZW1wdGVkLiBBbiBvdmVyc2l6ZWQgYmF0Y2ggaXMKcmVqZWN0ZWQgYmVmb3JlIGFueSBpdGVtIGlzIHByb2Nlc3NlZC4AAAAAC2NoYXJnZV9tYW55AAAAAAEAAAAAAAAAB3N1Yl9pZHMAAAAD6gAAAAYAAAABAAAD6QAAA+oAAAfQAAAAEENoYXJnZU1hbnlSZXN1bHQAAAAD",
        "AAAAAAAAAIVDcmVhdGUgYSBwbGFuLiBSZXF1aXJlcyB0aGUgbWVyY2hhbnQncyBhdXRob3JpemF0aW9uLCBhbmQgYHRva2VuYCBtdXN0IGJlCm9uIHRoZSBhbGxvdy1saXN0IChzZWUgYGFsbG93X3Rva2VuYCkuIFJldHVybnMgdGhlIHBsYW4gaWQuAAAAAAAAC2NyZWF0ZV9wbGFuAAAAAAQAAAAAAAAACG1lcmNoYW50AAAAEwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABnBlcmlvZAAAAAAABgAAAAEAAAPpAAAABgAAAAM=",
        "AAAAAAAAAFFDb21wbGV0ZSBhIHR3by1zdGVwIGFkbWluIHRyYW5zZmVyLiBSZXF1aXJlcyB0aGUgbm9taW5hdGVkIGFkbWluJ3MgYXV0aG9yaXphdGlvbi4AAAAAAAAMYWNjZXB0X2FkbWluAAAAAAAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAYxTZXQgdGhlIGNvbnRyYWN0IGFkbWluIGF0b21pY2FsbHkgYXQgZGVwbG95bWVudC4gUmVwbGFjZXMgdGhlIG9sZApgaW5pdF9hZG1pbmAgY2FsbCB0aGF0IHJhbiBhcyBhIHNlcGFyYXRlIHRyYW5zYWN0aW9uIGFmdGVyCmRlcGxveW1lbnQsIHdoaWNoIGxlZnQgYSB3aW5kb3cgd2hlcmUgYW55b25lIGNvdWxkIGNsYWltIHRoZSByb2xlCmZpcnN0IChzZWUgYGRvY3MvVEhSRUFUX01PREVMLm1kYCwgaXRlbSA2KS4gVGhlcmUgaXMgbm8gd2F5IHRvIGNhbGwKdGhpcyBhZ2FpbiBvciBvdGhlcndpc2UgcmVzZXQgdGhlIGFkbWluOyB0aGUgb25seSB3YXkgdG8gY2hhbmdlIGl0CmFmdGVyd2FyZHMgaXMgdGhlIHR3by1zdGVwIGBub21pbmF0ZV9hZG1pbmAgLyBgYWNjZXB0X2FkbWluYCB0cmFuc2Zlci4AAAANX19jb25zdHJ1Y3RvcgAAAAAAAAEAAAAAAAAABWFkbWluAAAAAAAAEwAAAAA=",
        "AAAAAAAAAJpSZW1vdmUgYHRva2VuYCBmcm9tIHRoZSBhbGxvdy1saXN0LiBOZXcgcGxhbnMgY2FuIG5vIGxvbmdlciB1c2UgaXQ7CmV4aXN0aW5nIHBsYW5zIGFuZCBzdWJzY3JpcHRpb25zIGFyZSBub3QgYWZmZWN0ZWQuIFJlcXVpcmVzIHRoZQphZG1pbidzIGF1dGhvcml6YXRpb24uAAAAAAAOZGlzYWxsb3dfdG9rZW4AAAAAAAEAAAAAAAAABXRva2VuAAAAAAAAEwAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAGZTdGFydCBhIHR3by1zdGVwIGFkbWluIHRyYW5zZmVyIGJ5IG5vbWluYXRpbmcgYG5ld19hZG1pbmAuClJlcXVpcmVzIHRoZSBjdXJyZW50IGFkbWluJ3MgYXV0aG9yaXphdGlvbi4AAAAAAA5ub21pbmF0ZV9hZG1pbgAAAAAAAQAAAAAAAAAJbmV3X2FkbWluAAAAAAAAEwAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAadDb21wbGV0ZSBhIHBsYW4gdHJhbnNmZXIuIFJlcXVpcmVzIHRoZSBub21pbmVlJ3MgYXV0aG9yaXphdGlvbi4KClRoZSBub21pbmVlIGJlY29tZXMgdGhlIHBsYW4ncyBtZXJjaGFudDogZXZlcnkgbGF0ZXIgYGNoYXJnZWAgYW5kIG5ldwpzdWJzY3JpcHRpb24gcGF5cyB0aGVtLCBhbmQgb25seSB0aGV5IGNhbiBtYW5hZ2UgdGhlIHBsYW4uIFRoZSBwbGFuJ3MKdG9rZW4sIGFtb3VudCwgcGVyaW9kLCB0cmlhbCBhbmQgY2FwIGFyZSB1bmNoYW5nZWQsIGFuZCBleGlzdGluZwpzdWJzY3JpcHRpb25zIGtlZXAgdGhlaXIgc2NoZWR1bGUuIFRoZSBwbGFuIG1vdmVzIGZyb20gdGhlIHByZXZpb3VzCm1lcmNoYW50J3MgYGxpc3RfcGxhbnNgIGluZGV4IHRvIHRoZSBlbmQgb2YgdGhlIG5ldyBtZXJjaGFudCdzLgpCbG9ja2VkIHdoaWxlIHBhdXNlZC4AAAAAD2FjY2VwdF9tZXJjaGFudAAAAAABAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAIFTdG9wIGEgcGxhbi4gTm8gbmV3IHN1YnNjcmlwdGlvbnMgYXJlIGFjY2VwdGVkIGFuZCBleGlzdGluZyBvbmVzIGNhbiBubwpsb25nZXIgYmUgY2hhcmdlZC4gUmVxdWlyZXMgdGhlIG1lcmNoYW50J3MgYXV0aG9yaXphdGlvbi4AAAAAAAAPZGVhY3RpdmF0ZV9wbGFuAAAAAAEAAAAAAAAAB3BsYW5faWQAAAAABgAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAAAAAAAQZ2V0X3N1YnNjcmlwdGlvbgAAAAEAAAAAAAAABnN1Yl9pZAAAAAAABgAAAAEAAAPpAAAH0AAAAAxTdWJzY3JpcHRpb24AAAAD",
        "AAAAAAAAACxgdHJ1ZWAgaWYgcGxhbnMgY2FuIGJlIGNyZWF0ZWQgd2l0aCBgdG9rZW5gLgAAABBpc190b2tlbl9hbGxvd2VkAAAAAQAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAQAAAAE=",
        "AAAAAAAAALtTZXQgdGhlIGZyZWUtdHJpYWwgbGVuZ3RoIChpbiBzZWNvbmRzKSBmb3IgbmV3IHN1YnNjcmlwdGlvbnMgdG8gYSBwbGFuLgpgMGAgcmVtb3ZlcyB0aGUgdHJpYWwuIFN1YnNjcmlwdGlvbnMgdGhhdCBhbHJlYWR5IGV4aXN0IGtlZXAgdGhlaXIKc2NoZWR1bGUuIFJlcXVpcmVzIHRoZSBtZXJjaGFudCdzIGF1dGhvcml6YXRpb24uAAAAABBzZXRfdHJpYWxfcGVyaW9kAAAAAgAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAAAAAAx0cmlhbF9wZXJpb2QAAAAGAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAAMFFeHRlbmQgdGhlIFRUTCBvZiBhIHN1YnNjcmlwdGlvbiBhbmQgaXRzIHJlZmVyZW5jZWQgcGxhbiB3aXRob3V0IG1vZGlmeWluZwp0aGVpciBzdG9yZWQgdmFsdWVzLiBQZXJtaXNzaW9ubGVzczogYW55b25lICh1c2VycyBvciBrZWVwZXJzKSBtYXkgY2FsbAppdCB0byBwcmV2ZW50IHVudG91Y2hlZCBlbnRyaWVzIGZyb20gZXhwaXJpbmcuAAAAAAAAEWJ1bXBfc3Vic2NyaXB0aW9uAAAAAAAAAQAAAAAAAAAGc3ViX2lkAAAAAAAGAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAAAAAAAARZ2V0X3BlbmRpbmdfYWRtaW4AAAAAAAAAAAAAAQAAA+gAAAAT",
        "AAAAAAAAAVpTdGFydCBhIHR3by1zdGVwIHRyYW5zZmVyIG9mIGEgcGxhbiB0byBgbmV3X21lcmNoYW50YCAoc2VlCmBkb2NzL2Fkci8wMDA5LXR3by1zdGVwLXBsYW4tdHJhbnNmZXIubWRgKS4gUmVxdWlyZXMgdGhlIGN1cnJlbnQKbWVyY2hhbnQncyBhdXRob3JpemF0aW9uIGFuZCBhbiBhY3RpdmUgcGxhbi4gQSBuZXcgbm9taW5hdGlvbiByZXBsYWNlcwphbnkgcGVuZGluZyBvbmUsIHNvIG9ubHkgdGhlIGxhdGVzdCBub21pbmVlIGNhbiBhY2NlcHQuIE5vdGhpbmcgYWJvdXQKdGhlIHBsYW4gY2hhbmdlcyB1bnRpbCB0aGUgbm9taW5lZSBjYWxscyBgYWNjZXB0X21lcmNoYW50YC4gQmxvY2tlZAp3aGlsZSBwYXVzZWQuAAAAAAARbm9taW5hdGVfbWVyY2hhbnQAAAAAAAACAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAAAAAAADG5ld19tZXJjaGFudAAAABMAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAS1QYWdpbmF0ZWQgbGlzdCBvZiBzdWJzY3JpcHRpb24gaWRzIGNyZWF0ZWQgYnkgYHN1YnNjcmliZXJgIGluIGNyZWF0aW9uIG9yZGVyLgoKVXNlcyBhIDAtYmFzZWQgYHN0YXJ0YCBvZmZzZXQgYW5kIHJldHVybnMgYXQgbW9zdCBgbGltaXRgIGlkcyAoaW5jbHVkaW5nIGJvdGgKYWN0aXZlIGFuZCBjYW5jZWxsZWQgc3Vic2NyaXB0aW9ucykuIFJldHVybnMgYW4gZW1wdHkgdmVjdG9yIHdoZW4gdGhlCnN1YnNjcmliZXIgaGFzIG5vIHN1YnNjcmlwdGlvbnMsIGBsaW1pdCA9PSAwYCwgb3IgYHN0YXJ0YCBpcyBvdXQgb2YgcmFuZ2UuAAAAAAAAEmxpc3Rfc3Vic2NyaXB0aW9ucwAAAAAAAwAAAAAAAAAKc3Vic2NyaWJlcgAAAAAAEwAAAAAAAAAFc3RhcnQAAAAAAAAEAAAAAAAAAAVsaW1pdAAAAAAAAAQAAAABAAAD6gAAAAY=",
        "AAAAAAAAAAAAAAASc3Vic2NyaXB0aW9uX2NvdW50AAAAAAAAAAAAAQAAAAY=",
        "AAAAAAAAAPZDYXAgdGhlIG51bWJlciBvZiBhY3RpdmUgc3Vic2NyaXB0aW9ucyBhIHBsYW4gYWNjZXB0cy4gYE5vbmVgIHJlbW92ZXMKdGhlIGNhcC4gTG93ZXJpbmcgdGhlIGNhcCBiZWxvdyB0aGUgY3VycmVudCBjb3VudCBuZXZlciBjYW5jZWxzIGFueW9uZTsKaXQgb25seSBibG9ja3MgbmV3IHN1YnNjcmlwdGlvbnMgdW50aWwgZW5vdWdoIHN1YnNjcmliZXJzIGNhbmNlbC4KUmVxdWlyZXMgdGhlIG1lcmNoYW50J3MgYXV0aG9yaXphdGlvbi4AAAAAABNzZXRfbWF4X3N1YnNjcmliZXJzAAAAAAIAAAAAAAAAB3BsYW5faWQAAAAABgAAAAAAAAAPbWF4X3N1YnNjcmliZXJzAAAAA+gAAAAEAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAAGxUaGUgYWNjb3VudCBub21pbmF0ZWQgdG8gdGFrZSBvdmVyIGEgcGxhbiwgb3IgYE5vbmVgIHdoZW4gbm8gdHJhbnNmZXIKaXMgcGVuZGluZyBvciB0aGUgcGxhbiBkb2VzIG5vdCBleGlzdC4AAAAUZ2V0X3BlbmRpbmdfbWVyY2hhbnQAAAABAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAD6AAAABM=",
        "AAAAAAAAAFZUaGUgcGxhbidzIG9mZi1jaGFpbiB0ZXJtcyBoYXNoLCBvciBgTm9uZWAgaWYgdGhlIG1lcmNoYW50IGhhcyBub3QKc2V0IG9uZS4gUmVhZC1vbmx5LgAAAAAAFmdldF9wbGFuX21ldGFkYXRhX2hhc2gAAAAAAAEAAAAAAAAAB3BsYW5faWQAAAAABgAAAAEAAAPoAAAD7gAAACA=",
        "AAAAAAAAAi5TZXQgKG9yIHJlcGxhY2UpIGEgMzItYnl0ZSBoYXNoIG9mIGEgcGxhbidzIG9mZi1jaGFpbiB0ZXJtcyBkb2N1bWVudCwKc28gYSBzdWJzY3JpYmVyIGNhbiBjaGVjayB0aGF0IHRoZSB0ZXJtcyB0aGV5IHNhdyBhcmUgdGhlIG9uZXMgdGhlCm1lcmNoYW50IGNvbW1pdHRlZCB0by4gUHVyZWx5IGluZm9ybWF0aW9uYWw6IGl0IGRvZXMgbm90IGFmZmVjdApgY3JlYXRlX3BsYW5gLCBgc3Vic2NyaWJlYCBvciBgY2hhcmdlYCwgYW5kIGlzIHN0b3JlZCBzZXBhcmF0ZWx5IGZyb20KYFBsYW5gIHNvIGV4aXN0aW5nIHBsYW4gc3RvcmFnZSBpcyB1bmFmZmVjdGVkLiBSZXF1aXJlcyB0aGUgcGxhbidzCm1lcmNoYW50J3MgYXV0aG9yaXphdGlvbi4gQWxsb3dlZCB3aGlsZSB0aGUgY29udHJhY3QgaXMgcGF1c2VkIGFuZCBvbgphIGRlYWN0aXZhdGVkIHBsYW4sIG1hdGNoaW5nIGBzZXRfdHJpYWxfcGVyaW9kYCBhbmQKYHNldF9tYXhfc3Vic2NyaWJlcnNgOiBsaWtlIHRob3NlLCBpdCBvbmx5IGNoYW5nZXMgaG93IHRoZSBwbGFuIGlzCmRlc2NyaWJlZCwgbm90IHdoYXQgaXQgY2hhcmdlcy4AAAAAABZzZXRfcGxhbl9tZXRhZGF0YV9oYXNoAAAAAAACAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAAAAAAABGhhc2gAAAPuAAAAIAAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAbtOdW1iZXIgb2YgYEFjdGl2ZWAgc3Vic2NyaXB0aW9ucyBvbiBhIHBsYW4uIFJlYWQtb25seS4KClRoaXMgcmVhZHMgdGhlIHNhbWUgYEFjdGl2ZVN1YnMocGxhbl9pZClgIGNvdW50ZXIgdGhhdCBlbmZvcmNlcwpgbWF4X3N1YnNjcmliZXJzYCwgc28gaXQgaXMgbmV2ZXIgYSBzZWNvbmQgY29weSB0aGF0IGNvdWxkIGRyaWZ0Lgpgc3Vic2NyaWJlYCByYWlzZXMgaXQgYnkgb25lOyBgY2FuY2VsYCAoYW5kIGVhY2ggaWQgaW4gYGNhbmNlbF9tYW55YCkKbG93ZXJzIGl0IGJ5IG9uZS4gQ2FuY2VsbGVkIHN1YnNjcmlwdGlvbnMgYXJlIG5ldmVyIGNvdW50ZWQuIENoYXJnZXMsCnBhdXNpbmcsIGRlYWN0aXZhdGluZyB0aGUgcGxhbiBhbmQgdHJhbnNmZXJyaW5nIGl0IHRvIGEgbmV3IG1lcmNoYW50CmxlYXZlIGl0IHVuY2hhbmdlZC4gUmV0dXJucyAwIGZvciB1bmtub3duIHBsYW5zLgAAAAAXYWN0aXZlX3N1YnNjcmliZXJfY291bnQAAAAAAQAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAQ=",
        "AAAAAAAAAZJSZXR1cm4gdGhlIGN1cnJlbnQgY2hhcmdlIHN0YXRlIG9mIGEgc3Vic2NyaXB0aW9uLgoKYENhbmNlbGxlZGAgcmVmbGVjdHMgc3RvcmVkIHN0YXRlLiBgUGF1c2VkYCBtZWFucyB0aGUgY29udHJhY3QgaXMgcGF1c2VkCm9yIHRoZSBwbGFuIGlzIGluYWN0aXZlLiBPdGhlcndpc2UsIGBEdWVgIG1lYW5zIHRoZSBuZXh0IGNoYXJnZSB0aW1lIGhhcwphcnJpdmVkOyBgQWN0aXZlYCBtZWFucyBpdCBoYXMgbm90LiBUaGlzIHZpZXcgZG9lcyBub3QgY2hhbmdlIHRoZSBzdG9yZWQKc3Vic2NyaXB0aW9uIHN0YXR1cy4gUmV0dXJucyBgU3Vic2NyaXB0aW9uTm90Rm91bmRgIGZvciBhbiB1bmtub3duIGlkCmFuZCBgUGxhbk5vdEZvdW5kYCBpZiB0aGUgc3Vic2NyaXB0aW9uJ3MgcGxhbiBpcyB1bmF2YWlsYWJsZS4AAAAAABdnZXRfc3Vic2NyaXB0aW9uX3N0YXR1cwAAAAABAAAAAAAAAAZzdWJfaWQAAAAAAAYAAAABAAAD6QAAB9AAAAASU3Vic2NyaXB0aW9uU3RhdHVzAAAAAAAD",
        "AAAAAAAAAbtTdWJzY3JpYmUgYW5kIGdyYW50IHRoaXMgY29udHJhY3QgdGhlIGFsbG93YW5jZSBmb3IgZnV0dXJlIGNoYXJnZXMgaW4Kb25lIHN1YnNjcmliZXIgYXV0aG9yaXphdGlvbiB0cmVlLiBUaGUgZmlyc3QgcGVyaW9kIGlzIHN0aWxsIHBhaWQKZGlyZWN0bHkgdG8gdGhlIG1lcmNoYW50ICh1bmxlc3MgdGhlIHBsYW4gaGFzIGEgZnJlZSB0cmlhbCkuCgpgYWxsb3dhbmNlYCBpcyB0aGUgdG90YWwgdG9rZW4gYW1vdW50IHRoaXMgY29udHJhY3QgbWF5IGxhdGVyIHB1bGwgdmlhCmBjaGFyZ2VgOyBpdCBpcyBub3QgYW4gdW5saW1pdGVkIGFwcHJvdmFsLiBgbGl2ZV91bnRpbF9sZWRnZXJgIGlzIHRoZQp0b2tlbiBhbGxvd2FuY2UgZXhwaXJhdGlvbiBsZWRnZXIuCgpSZWplY3RzIGBTZWxmU3Vic2NyaXB0aW9uYCB3aGVuIGBzdWJzY3JpYmVyYCBpcyB0aGUgcGxhbidzIG1lcmNoYW50LgAAAAAXc3Vic2NyaWJlX3dpdGhfYXBwcm92YWwAAAAABAAAAAAAAAAKc3Vic2NyaWJlcgAAAAAAEwAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAAAAAAlhbGxvd2FuY2UAAAAAAAALAAAAAAAAABFsaXZlX3VudGlsX2xlZGdlcgAAAAAAAAQAAAABAAAD6QAAAAYAAAAD",
        "AAAAAAAAAKlXaXRoZHJhdyBhIHBlbmRpbmcgcGxhbiB0cmFuc2Zlci4gUmVxdWlyZXMgdGhlIGN1cnJlbnQgbWVyY2hhbnQncwphdXRob3JpemF0aW9uLiBBbGxvd2VkIHdoaWxlIHBhdXNlZCBhbmQgb24gZGVhY3RpdmF0ZWQgcGxhbnMsIGJlY2F1c2UKaXQgb25seSByZW1vdmVzIGEgcGVuZGluZyBjaGFuZ2UuAAAAAAAAGmNhbmNlbF9tZXJjaGFudF9ub21pbmF0aW9uAAAAAAABAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAD6QAAAAIAAAAD",
        "AAAAAQAAADBBIHJlY3VycmluZy1wYXltZW50IG9mZmVyIGNyZWF0ZWQgYnkgYSBtZXJjaGFudC4AAAAAAAAABFBsYW4AAAAHAAAAL2BmYWxzZWAgb25jZSB0aGUgbWVyY2hhbnQgZGVhY3RpdmF0ZXMgdGhlIHBsYW4uAAAAAAZhY3RpdmUAAAAAAAEAAAA5QW1vdW50IGNoYXJnZWQgZWFjaCBwZXJpb2QsIGluIHRoZSB0b2tlbidzIHNtYWxsZXN0IHVuaXQuAAAAAAAABmFtb3VudAAAAAAACwAAAFtNYXhpbXVtIG51bWJlciBvZiBhY3RpdmUgc3Vic2NyaXB0aW9ucyB0aGUgcGxhbiBhY2NlcHRzLiBgTm9uZWAgKHRoZQpkZWZhdWx0KSBtZWFucyBubyBjYXAuAAAAAA9tYXhfc3Vic2NyaWJlcnMAAAAD6AAAAAQAAACQQWNjb3VudCB0aGF0IHJlY2VpdmVzIGV2ZXJ5IHBheW1lbnQgYW5kIG1hbmFnZXMgdGhlIHBsYW4uIEl0IGNoYW5nZXMKb25seSB0aHJvdWdoIHRoZSB0d28tc3RlcCBgbm9taW5hdGVfbWVyY2hhbnRgIC8gYGFjY2VwdF9tZXJjaGFudGAKdHJhbnNmZXIuAAAACG1lcmNoYW50AAAAEwAAABhTZWNvbmRzIGJldHdlZW4gY2hhcmdlcy4AAAAGcGVyaW9kAAAAAAAGAAAAHlNFUC00MSB0b2tlbiB1c2VkIGZvciBwYXltZW50LgAAAAAABXRva2VuAAAAAAAAEwAAAHJGcmVlLXRyaWFsIGxlbmd0aCBpbiBzZWNvbmRzIGJlZm9yZSB0aGUgZmlyc3QgY2hhcmdlLiBgMGAgbWVhbnMgbm8KdHJpYWw6IHRoZSBmaXJzdCBwZXJpb2QgaXMgcGFpZCBvbiBgc3Vic2NyaWJlYC4AAAAAAAx0cmlhbF9wZXJpb2QAAAAG",
        "AAAAAQAAACNBIHN1YnNjcmliZXIncyBlbnJvbG1lbnQgaW4gYSBwbGFuLgAAAAAAAAAADFN1YnNjcmlwdGlvbgAAAAUAAAB7TnVtYmVyIG9mIHN1Y2Nlc3NmdWwgcGF5bWVudHMgc28gZmFyIChpbmNsdWRpbmcgdGhlIGZpcnN0KS4gU3RhcnRzIGF0CmAwYCBmb3IgYSBzdWJzY3JpcHRpb24gdGhhdCBiZWdpbnMgd2l0aCBhIGZyZWUgdHJpYWwuAAAAAAdjaGFyZ2VzAAAAAAQAAABETGVkZ2VyIHRpbWVzdGFtcCAoc2Vjb25kcykgZnJvbSB3aGljaCB0aGUgbmV4dCBjaGFyZ2UgbWF5IGJlIHB1bGxlZC4AAAALbmV4dF9jaGFyZ2UAAAAABgAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAT1N0b3JlZCBzdGF0dXM7IGR1ZSBhbmQgcGF1c2VkIHN0YXRlcyBhcmUgY29tcHV0ZWQgYnkKYGdldF9zdWJzY3JpcHRpb25fc3RhdHVzYC4AAAAABnN0YXR1cwAAAAAH0AAAABJTdWJzY3JpcHRpb25TdGF0dXMAAAAAAAAAAAAKc3Vic2NyaWJlcgAAAAAAEw==",
        "AAAAAQAAAL1PdXRjb21lIGZvciBvbmUgaWQgc3VibWl0dGVkIHRvIGBjaGFyZ2VfbWFueWAuCgpgZXJyb3JgIGlzIGBOb25lYCB3aGVuIHRoZSBjaGFyZ2UgY29tcGxldGVkLiBPdGhlcndpc2UgaXQgY29udGFpbnMgdGhlCm51bWVyaWMgdmFsdWUgb2YgW2BjcmF0ZTo6RXJyb3JgXSB0aGF0IGNhdXNlZCB0aGlzIGl0ZW0gdG8gYmUgc2tpcHBlZC4AAAAAAAAAAAAAEENoYXJnZU1hbnlSZXN1bHQAAAACAAAAAAAAAAVlcnJvcgAAAAAAA+gAAAAEAAAAAAAAAAZzdWJfaWQAAAAAAAY=",
        "AAAAAgAAAAAAAAAAAAAAElN1YnNjcmlwdGlvblN0YXR1cwAAAAAABAAAAAAAAACJU3RvcmVkIHN0YXR1cyBmb3IgYSBzdWJzY3JpcHRpb24gdGhhdCBoYXMgbm90IGJlZW4gY2FuY2VsbGVkLiBUaGUKc3RhdHVzIHZpZXcgbWF5IHJlcG9ydCBgRHVlYCBpbnN0ZWFkIHdoZW4gaXRzIG5leHQgY2hhcmdlIHRpbWUgYXJyaXZlcy4AAAAAAAAGQWN0aXZlAAAAAAAAAAAAKlN0b3JlZCB0ZXJtaW5hbCBzdGF0dXMgYWZ0ZXIgY2FuY2VsbGF0aW9uLgAAAAAACUNhbmNlbGxlZAAAAAAAAAAAAABGQ29tcHV0ZWQgYnkgYGdldF9zdWJzY3JpcHRpb25fc3RhdHVzYDsgbm90IHN0b3JlZCBvbiB0aGUgc3Vic2NyaXB0aW9uLgAAAAAAA0R1ZQAAAAAAAAAAa0NvbXB1dGVkIGJ5IGBnZXRfc3Vic2NyaXB0aW9uX3N0YXR1c2Agd2hpbGUgdGhlIGNvbnRyYWN0IG9yIHBsYW4gaXMKcGF1c2VkOyBub3Qgc3RvcmVkIG9uIHRoZSBzdWJzY3JpcHRpb24uAAAAAAZQYXVzZWQAAA==",
        "AAAABAAAADdFcnJvcnMgcmV0dXJuZWQgYnkgdGhlIGBzdWJzY3JpcHRpb24tbWFuYWdlcmAgY29udHJhY3QuAAAAAAAAAAAFRXJyb3IAAAAAAAAZAAAAJlBsYW4gYW1vdW50IG11c3QgYmUgc3RyaWN0bHkgcG9zaXRpdmUuAAAAAAANSW52YWxpZEFtb3VudAAAAAAAAAEAAABPUGxhbiBwZXJpb2QgaXMgc2hvcnRlciB0aGFuIGBNSU5fUEVSSU9EX1NFQ1NgIG9yIGxvbmdlciB0aGFuCmBNQVhfUEVSSU9EX1NFQ1NgLgAAAAANSW52YWxpZFBlcmlvZAAAAAAAAAIAAAAhTm8gcGxhbiBleGlzdHMgd2l0aCB0aGUgZ2l2ZW4gaWQuAAAAAAAADFBsYW5Ob3RGb3VuZAAAAAMAAAApVGhlIHBsYW4gd2FzIGRlYWN0aXZhdGVkIGJ5IGl0cyBtZXJjaGFudC4AAAAAAAAMUGxhbkluYWN0aXZlAAAABAAAAGxUaGUgcGxhbiBoYXMgcmVhY2hlZCBpdHMgYG1heF9zdWJzY3JpYmVyc2AgY2FwLiAoQ29kZSAxNjogY29kZXMgMTAtMTUKYXJlIHJlc2VydmVkIGJ5IHRoZSBhZG1pbi9wYXVzZSB3b3JrLikAAAAIUGxhbkZ1bGwAAAAQAAAAKU5vIHN1YnNjcmlwdGlvbiBleGlzdHMgd2l0aCB0aGUgZ2l2ZW4gaWQuAAAAAAAAFFN1YnNjcmlwdGlvbk5vdEZvdW5kAAAABQAAACRUaGUgc3Vic2NyaXB0aW9uIGhhcyBiZWVuIGNhbmNlbGxlZC4AAAAVU3Vic2NyaXB0aW9uTm90QWN0aXZlAAAAAAAABgAAAB9UaGUgbmV4dCBjaGFyZ2UgaXMgbm90IGR1ZSB5ZXQuAAAAAAZOb3REdWUAAAAAAAcAAABGVGhlIHRva2VuIHRyYW5zZmVyIGZhaWxlZCAodXN1YWxseSBpbnN1ZmZpY2llbnQgYmFsYW5jZSBvciBhbGxvd2FuY2UpLgAAAAAADVBheW1lbnRGYWlsZWQAAAAAAAAIAAAAIFRoZSBwbGFuIGlzIGFscmVhZHkgZGVhY3RpdmF0ZWQuAAAAE1BsYW5BbHJlYWR5SW5hY3RpdmUAAAAACQAAAMRDb250cmFjdCBhZG1pbiBoYXMgbm90IGJlZW4gaW5pdGlhbGl6ZWQuIFVucmVhY2hhYmxlIHRocm91Z2ggdGhpcwpjb250cmFjdCdzIG93biBBUEkgbm93IHRoYXQgdGhlIGFkbWluIGlzIHNldCBieSB0aGUgY29uc3RydWN0b3IgYXQKZGVwbG95bWVudDsga2VwdCBhcyBhIGRlZmVuc2l2ZSBjaGVjayBpbiBhZG1pbi1nYXRlZCBmdW5jdGlvbnMuAAAAE0FkbWluTm90SW5pdGlhbGl6ZWQAAAAACwAAACNObyBwZW5kaW5nIGFkbWluIG5vbWluYXRpb24gZXhpc3RzLgAAAAAOTm9QZW5kaW5nQWRtaW4AAAAAAAwAAAAhVGhlIGNvbnRyYWN0IGlzIGN1cnJlbnRseSBwYXVzZWQuAAAAAAAADkNvbnRyYWN0UGF1c2VkAAAAAAANAAAAH1RoZSBjb250cmFjdCBpcyBhbHJlYWR5IHBhdXNlZC4AAAAADUFscmVhZHlQYXVzZWQAAAAAAAAOAAAAG1RoZSBjb250cmFjdCBpcyBub3QgcGF1c2VkLgAAAAAJTm90UGF1c2VkAAAAAAAADwAAADtUaGUgdG9rZW4gaXMgbm90IG9uIHRoZSBhbGxvdy1saXN0LCBzbyBwbGFucyBjYW5ub3QgdXNlIGl0LgAAAAAPVG9rZW5Ob3RBbGxvd2VkAAAAABEAAAAnVGhlIHRva2VuIGlzIGFscmVhZHkgb24gdGhlIGFsbG93LWxpc3QuAAAAABNUb2tlbkFscmVhZHlBbGxvd2VkAAAAABIAAAB9VGhlIG5leHQgY2hhcmdlIGRhdGUgd291bGQgYmUgcGFzdCB0aGUgbGFyZ2VzdCByZXByZXNlbnRhYmxlIGxlZGdlcgp0aW1lc3RhbXAsIHNvIHRoZSBzY2hlZHVsZSBjYW5ub3QgYWR2YW5jZS4gTm8gZnVuZHMgbW92ZS4AAAAAAAAQU2NoZWR1bGVPdmVyZmxvdwAAABMAAAA/VGhlIHN1YnNjcmliZXIgYWxyZWFkeSBoYXMgYW4gYWN0aXZlIHN1YnNjcmlwdGlvbiB0byB0aGlzIHBsYW4uAAAAABtEdXBsaWNhdGVBY3RpdmVTdWJzY3JpcHRpb24AAAAAFAAAAEtUaGUgc3VwcGxpZWQgYmF0Y2ggZXhjZWVkcyB0aGUgYm91bmRlZCBgY2hhcmdlX21hbnlgIG9yIGBjYW5jZWxfbWFueWAKc2l6ZS4AAAAADUJhdGNoVG9vTGFyZ2UAAAAAAAAVAAAAd0Egc3Vic2NyaXB0aW9uIGluIGEgYGNhbmNlbF9tYW55YCBsaXN0IGJlbG9uZ3MgdG8gYSBkaWZmZXJlbnQKc3Vic2NyaWJlciB0aGFuIHRoZSBvbmUgd2hvIHNpZ25lZC4gTm90aGluZyBpcyBjYW5jZWxsZWQuAAAAABJTdWJzY3JpYmVyTWlzbWF0Y2gAAAAAABYAAABgYGFjY2VwdF9tZXJjaGFudGAgb3IgYGNhbmNlbF9tZXJjaGFudF9ub21pbmF0aW9uYCB3YXMgY2FsbGVkIG9uIGEgcGxhbgp3aXRoIG5vIHBlbmRpbmcgdHJhbnNmZXIuAAAAEU5vUGVuZGluZ01lcmNoYW50AAAAAAAAFwAAADZgbm9taW5hdGVfbWVyY2hhbnRgIG5hbWVkIHRoZSBwbGFuJ3MgY3VycmVudCBtZXJjaGFudC4AAAAAABFOb21pbmVlSXNNZXJjaGFudAAAAAAAABgAAABCVGhlIHBsYW4gb3Igc3Vic2NyaXB0aW9uIElEIGNvdW50ZXIgaGFzIHJlYWNoZWQgaXRzIG1heGltdW0gdmFsdWUuAAAAAAALSWRFeGhhdXN0ZWQAAAAAGQAAADRBIG1lcmNoYW50IGF0dGVtcHRlZCB0byBzdWJzY3JpYmUgdG8gdGhlaXIgb3duIHBsYW4uAAAAEFNlbGZTdWJzY3JpcHRpb24AAAAa",
        "AAAABQAAAAAAAAAAAAAAB0NoYXJnZWQAAAAAAQAAAAdjaGFyZ2VkAAAAAAQAAAAAAAAABnN1Yl9pZAAAAAAABgAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAAAAAAB2NoYXJnZXMAAAAABAAAAAAAAAAAAAAAC25leHRfY2hhcmdlAAAAAAYAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAACUNhbmNlbGxlZAAAAAAAAAEAAAAJY2FuY2VsbGVkAAAAAAAAAQAAAAAAAAAGc3ViX2lkAAAAAAAGAAAAAQAAAAI=",
        "AAAABQAAAAAAAAAAAAAAClN1YnNjcmliZWQAAAAAAAEAAAAKc3Vic2NyaWJlZAAAAAAAAwAAAAAAAAAGc3ViX2lkAAAAAAAGAAAAAQAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAAAAAAKc3Vic2NyaWJlcgAAAAAAEwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAC1BsYW5DcmVhdGVkAAAAAAEAAAAMcGxhbl9jcmVhdGVkAAAABQAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAAAAAAIbWVyY2hhbnQAAAATAAAAAAAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAAAAAAGcGVyaW9kAAAAAAAGAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAADFRva2VuQWxsb3dlZAAAAAEAAAANdG9rZW5fYWxsb3dlZAAAAAAAAAEAAAAAAAAABXRva2VuAAAAAAAAEwAAAAEAAAAC",
        "AAAABQAAAAAAAAAAAAAADlRyaWFsUGVyaW9kU2V0AAAAAAABAAAAEHRyaWFsX3BlcmlvZF9zZXQAAAACAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAAAAAAAAx0cmlhbF9wZXJpb2QAAAAGAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAD1BsYW5EZWFjdGl2YXRlZAAAAAABAAAAEHBsYW5fZGVhY3RpdmF0ZWQAAAABAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAAAg==",
        "AAAABQAAAD5UaGUgbm9taW5lZSBhY2NlcHRlZDogdGhlIHBsYW4gbm93IGJlbG9uZ3MgdG8sIGFuZCBwYXlzLCBgdG9gLgAAAAAAAAAAAA9QbGFuVHJhbnNmZXJyZWQAAAAAAQAAABBwbGFuX3RyYW5zZmVycmVkAAAAAwAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAAAAAAEZnJvbQAAABMAAAAAAAAAAAAAAAJ0bwAAAAAAEwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAD1Rva2VuRGlzYWxsb3dlZAAAAAABAAAAEHRva2VuX2Rpc2FsbG93ZWQAAAABAAAAAAAAAAV0b2tlbgAAAAAAABMAAAABAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAEU1heFN1YnNjcmliZXJzU2V0AAAAAAAAAQAAABNtYXhfc3Vic2NyaWJlcnNfc2V0AAAAAAIAAAAAAAAAB3BsYW5faWQAAAAABgAAAAEAAAAAAAAAD21heF9zdWJzY3JpYmVycwAAAAPoAAAABAAAAAAAAAAC",
        "AAAABQAAAGhBIG1lcmNoYW50IG5vbWluYXRlZCBgbm9taW5lZWAgdG8gdGFrZSBvdmVyIHRoZSBwbGFuLiBSZXBsYWNlcyBhbnkgZWFybGllcgpub21pbmF0aW9uIGZvciB0aGUgc2FtZSBwbGFuLgAAAAAAAAARTWVyY2hhbnROb21pbmF0ZWQAAAAAAAABAAAAEm1lcmNoYW50X25vbWluYXRlZAAAAAAAAwAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAAAAAAIbWVyY2hhbnQAAAATAAAAAAAAAAAAAAAHbm9taW5lZQAAAAATAAAAAAAAAAI=",
        "AAAABQAAAEZUaGUgcGxhbidzIG1lcmNoYW50IHNldCAob3IgcmVwbGFjZWQpIHRoZSBwbGFuJ3Mgb2ZmLWNoYWluIHRlcm1zIGhhc2guAAAAAAAAAAAAE1BsYW5NZXRhZGF0YUhhc2hTZXQAAAAAAQAAABZwbGFuX21ldGFkYXRhX2hhc2hfc2V0AAAAAAACAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAAAAAAAARoYXNoAAAD7gAAACAAAAAAAAAAAg==",
        "AAAABQAAADpUaGUgbWVyY2hhbnQgd2l0aGRyZXcgdGhlIHBlbmRpbmcgbm9taW5hdGlvbiBvZiBgbm9taW5lZWAuAAAAAAAAAAAAG01lcmNoYW50Tm9taW5hdGlvbkNhbmNlbGxlZAAAAAABAAAAHW1lcmNoYW50X25vbWluYXRpb25fY2FuY2VsbGVkAAAAAAAAAgAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAAAAAAHbm9taW5lZQAAAAATAAAAAAAAAAI=" ]),
      options
    )
  }
  public readonly fromJSON = {
    pause: this.txFromJSON<Result<void>>,
        cancel: this.txFromJSON<Result<void>>,
        charge: this.txFromJSON<Result<void>>,
        is_due: this.txFromJSON<boolean>,
        unpause: this.txFromJSON<Result<void>>,
        version: this.txFromJSON<u32>,
        get_plan: this.txFromJSON<Result<Plan>>,
        get_admin: this.txFromJSON<Option<string>>,
        is_paused: this.txFromJSON<boolean>,
        subscribe: this.txFromJSON<Result<u64>>,
        list_plans: this.txFromJSON<Array<u64>>,
        plan_count: this.txFromJSON<u64>,
        allow_token: this.txFromJSON<Result<void>>,
        cancel_many: this.txFromJSON<Result<void>>,
        charge_many: this.txFromJSON<Result<Array<ChargeManyResult>>>,
        create_plan: this.txFromJSON<Result<u64>>,
        accept_admin: this.txFromJSON<Result<void>>,
        disallow_token: this.txFromJSON<Result<void>>,
        nominate_admin: this.txFromJSON<Result<void>>,
        accept_merchant: this.txFromJSON<Result<void>>,
        deactivate_plan: this.txFromJSON<Result<void>>,
        get_subscription: this.txFromJSON<Result<Subscription>>,
        is_token_allowed: this.txFromJSON<boolean>,
        set_trial_period: this.txFromJSON<Result<void>>,
        bump_subscription: this.txFromJSON<Result<void>>,
        get_pending_admin: this.txFromJSON<Option<string>>,
        nominate_merchant: this.txFromJSON<Result<void>>,
        list_subscriptions: this.txFromJSON<Array<u64>>,
        subscription_count: this.txFromJSON<u64>,
        set_max_subscribers: this.txFromJSON<Result<void>>,
        get_pending_merchant: this.txFromJSON<Option<string>>,
        get_plan_metadata_hash: this.txFromJSON<Option<Buffer>>,
        set_plan_metadata_hash: this.txFromJSON<Result<void>>,
        active_subscriber_count: this.txFromJSON<u32>,
        get_subscription_status: this.txFromJSON<Result<SubscriptionStatus>>,
        subscribe_with_approval: this.txFromJSON<Result<u64>>,
        cancel_merchant_nomination: this.txFromJSON<Result<void>>
  }
}