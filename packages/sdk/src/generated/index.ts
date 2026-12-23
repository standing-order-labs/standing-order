// GENERATED FILE - DO NOT EDIT.
// Produced by scripts/generate-bindings.sh with `stellar contract bindings typescript`
// (stellar 30.0.1) from contract CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4 on testnet.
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
    contractId: "CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4",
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
 * Account that receives every payment.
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
  status: SubscriptionStatus;
  subscriber: string;
}

export type SubscriptionStatus = {tag: "Active", values: void} | {tag: "Cancelled", values: void};

/**
 * Errors returned by the `subscription-manager` contract.
 */
export const Errors = {
  /**
   * Plan amount must be strictly positive.
   */
  1: {message:"InvalidAmount"},
  /**
   * Plan period is shorter than `MIN_PERIOD_SECS`.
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
   * Contract admin has already been initialized.
   */
  10: {message:"AdminAlreadyInitialized"},
  /**
   * Contract admin has not been initialized.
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
  19: {message:"ScheduleOverflow"}
}










export interface Client {
  /**
   * Construct and simulate a pause transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pause `create_plan`, `subscribe`, and `charge`. Subscribers can still `cancel`.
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
   */
  subscribe: ({subscriber, plan_id}: {subscriber: string, plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a init_admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Set the initial contract admin. Can only be called once.
   */
  init_admin: ({admin}: {admin: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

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
   * Construct and simulate a active_subscriber_count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Number of `Active` subscriptions on a plan, as counted for
   * `max_subscribers`. Returns 0 for unknown plans.
   */
  active_subscriber_count: ({plan_id}: {plan_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<u32>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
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
    return ContractClient.deploy(null, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAAAAAHNQYXVzZSBgY3JlYXRlX3BsYW5gLCBgc3Vic2NyaWJlYCwgYW5kIGBjaGFyZ2VgLiBTdWJzY3JpYmVycyBjYW4gc3RpbGwgYGNhbmNlbGAuClJlcXVpcmVzIHRoZSBhZG1pbidzIGF1dGhvcml6YXRpb24uAAAAAAVwYXVzZQAAAAAAAAAAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAHVDYW5jZWwgYSBzdWJzY3JpcHRpb24uIFJlcXVpcmVzIHRoZSBzdWJzY3JpYmVyJ3MgYXV0aG9yaXphdGlvbi4KU3Vic2NyaWJlcnMgc2hvdWxkIGFsc28gcmV2b2tlIHRoZWlyIHRva2VuIGFsbG93YW5jZS4AAAAAAAAGY2FuY2VsAAAAAAABAAAAAAAAAAZzdWJfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAJdQdWxsIHRoZSBuZXh0IHBheW1lbnQgZm9yIGEgc3Vic2NyaXB0aW9uLiBQZXJtaXNzaW9ubGVzczogYW55b25lIG1heSBjYWxsCml0IG9uY2UgdGhlIHN1YnNjcmlwdGlvbiBpcyBkdWUuIE1pc3NlZCBwZXJpb2RzIGFyZSBza2lwcGVkLCBub3QgYmFjay1iaWxsZWQuAAAAAAZjaGFyZ2UAAAAAAAEAAAAAAAAABnN1Yl9pZAAAAAAABgAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAIRgdHJ1ZWAgaWYgYGNoYXJnZShzdWJfaWQpYCB3b3VsZCBwYXNzIGl0cyB0aW1lIGFuZCBzdGF0dXMgY2hlY2tzIHJpZ2h0Cm5vdy4gSXQgZG9lcyBub3QgY2hlY2sgdGhlIHN1YnNjcmliZXIncyBiYWxhbmNlIG9yIGFsbG93YW5jZS4AAAAGaXNfZHVlAAAAAAABAAAAAAAAAAZzdWJfaWQAAAAAAAYAAAABAAAAAQ==",
        "AAAAAAAAAFRSZXN1bWUgYGNyZWF0ZV9wbGFuYCwgYHN1YnNjcmliZWAsIGFuZCBgY2hhcmdlYC4gUmVxdWlyZXMgdGhlIGFkbWluJ3MgYXV0aG9yaXphdGlvbi4AAAAHdW5wYXVzZQAAAAAAAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAACpDb250cmFjdCB2ZXJzaW9uLCBidW1wZWQgb24gZXZlcnkgcmVsZWFzZS4AAAAAAAd2ZXJzaW9uAAAAAAAAAAABAAAABA==",
        "AAAAAAAAAAAAAAAIZ2V0X3BsYW4AAAABAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAD6QAAB9AAAAAEUGxhbgAAAAM=",
        "AAAAAAAAAAAAAAAJZ2V0X2FkbWluAAAAAAAAAAAAAAEAAAPoAAAAEw==",
        "AAAAAAAAAAAAAAAJaXNfcGF1c2VkAAAAAAAAAAAAAAEAAAAB",
        "AAAAAAAAAVhTdWJzY3JpYmUgdG8gYSBwbGFuLiBXaXRob3V0IGEgdHJpYWwsIHRoZSBmaXJzdCBwZXJpb2QgaXMgcGFpZCBpbW1lZGlhdGVseQphbmQgZGlyZWN0bHkgdG8gdGhlIG1lcmNoYW50LiBJZiB0aGUgcGxhbiBoYXMgYSBgdHJpYWxfcGVyaW9kYCwgbm90aGluZyBpcwpwYWlkIG5vdyBhbmQgdGhlIGZpcnN0IGNoYXJnZSBiZWNvbWVzIGR1ZSB3aGVuIHRoZSB0cmlhbCBlbmRzLiBUbyBhbGxvdwpsYXRlciBjaGFyZ2VzIHRoZSBzdWJzY3JpYmVyIG11c3QgYWxzbyBjYWxsIHRoZSB0b2tlbidzCmBhcHByb3ZlKHN1YnNjcmliZXIsIDx0aGlzIGNvbnRyYWN0PiwgYW1vdW50LCBsaXZlX3VudGlsX2xlZGdlcilgLgAAAAlzdWJzY3JpYmUAAAAAAAACAAAAAAAAAApzdWJzY3JpYmVyAAAAAAATAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAD6QAAAAYAAAAD",
        "AAAAAAAAADhTZXQgdGhlIGluaXRpYWwgY29udHJhY3QgYWRtaW4uIENhbiBvbmx5IGJlIGNhbGxlZCBvbmNlLgAAAAppbml0X2FkbWluAAAAAAABAAAAAAAAAAVhZG1pbgAAAAAAABMAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAARdQYWdpbmF0ZWQgbGlzdCBvZiBwbGFuIGlkcyBjcmVhdGVkIGJ5IGBtZXJjaGFudGAsIGluIGNyZWF0aW9uIG9yZGVyLgoKVXNlcyBhIDAtYmFzZWQgYHN0YXJ0YCBvZmZzZXQgYW5kIHJldHVybnMgYXQgbW9zdCBgbGltaXRgIGlkcyAoYm90aCBhY3RpdmUKYW5kIGRlYWN0aXZhdGVkIHBsYW5zIGFyZSBpbmNsdWRlZCkuIFJldHVybnMgYW4gZW1wdHkgdmVjdG9yIHdoZW4gdGhlCm1lcmNoYW50IGhhcyBubyBwbGFucywgYGxpbWl0ID09IDBgLCBvciBgc3RhcnRgIGlzIG91dCBvZiByYW5nZS4AAAAACmxpc3RfcGxhbnMAAAAAAAMAAAAAAAAACG1lcmNoYW50AAAAEwAAAAAAAAAFc3RhcnQAAAAAAAAEAAAAAAAAAAVsaW1pdAAAAAAAAAQAAAABAAAD6gAAAAY=",
        "AAAAAAAAAAAAAAAKcGxhbl9jb3VudAAAAAAAAAAAAAEAAAAG",
        "AAAAAAAAAGhBZGQgYHRva2VuYCB0byB0aGUgYWxsb3ctbGlzdCBzbyBtZXJjaGFudHMgY2FuIGNyZWF0ZSBwbGFucyB3aXRoIGl0LgpSZXF1aXJlcyB0aGUgYWRtaW4ncyBhdXRob3JpemF0aW9uLgAAAAthbGxvd190b2tlbgAAAAABAAAAAAAAAAV0b2tlbgAAAAAAABMAAAABAAAD6QAAAAIAAAAD",
        "AAAAAAAAAIVDcmVhdGUgYSBwbGFuLiBSZXF1aXJlcyB0aGUgbWVyY2hhbnQncyBhdXRob3JpemF0aW9uLCBhbmQgYHRva2VuYCBtdXN0IGJlCm9uIHRoZSBhbGxvdy1saXN0IChzZWUgYGFsbG93X3Rva2VuYCkuIFJldHVybnMgdGhlIHBsYW4gaWQuAAAAAAAAC2NyZWF0ZV9wbGFuAAAAAAQAAAAAAAAACG1lcmNoYW50AAAAEwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABnBlcmlvZAAAAAAABgAAAAEAAAPpAAAABgAAAAM=",
        "AAAAAAAAAFFDb21wbGV0ZSBhIHR3by1zdGVwIGFkbWluIHRyYW5zZmVyLiBSZXF1aXJlcyB0aGUgbm9taW5hdGVkIGFkbWluJ3MgYXV0aG9yaXphdGlvbi4AAAAAAAAMYWNjZXB0X2FkbWluAAAAAAAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAJpSZW1vdmUgYHRva2VuYCBmcm9tIHRoZSBhbGxvdy1saXN0LiBOZXcgcGxhbnMgY2FuIG5vIGxvbmdlciB1c2UgaXQ7CmV4aXN0aW5nIHBsYW5zIGFuZCBzdWJzY3JpcHRpb25zIGFyZSBub3QgYWZmZWN0ZWQuIFJlcXVpcmVzIHRoZQphZG1pbidzIGF1dGhvcml6YXRpb24uAAAAAAAOZGlzYWxsb3dfdG9rZW4AAAAAAAEAAAAAAAAABXRva2VuAAAAAAAAEwAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAGZTdGFydCBhIHR3by1zdGVwIGFkbWluIHRyYW5zZmVyIGJ5IG5vbWluYXRpbmcgYG5ld19hZG1pbmAuClJlcXVpcmVzIHRoZSBjdXJyZW50IGFkbWluJ3MgYXV0aG9yaXphdGlvbi4AAAAAAA5ub21pbmF0ZV9hZG1pbgAAAAAAAQAAAAAAAAAJbmV3X2FkbWluAAAAAAAAEwAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAIFTdG9wIGEgcGxhbi4gTm8gbmV3IHN1YnNjcmlwdGlvbnMgYXJlIGFjY2VwdGVkIGFuZCBleGlzdGluZyBvbmVzIGNhbiBubwpsb25nZXIgYmUgY2hhcmdlZC4gUmVxdWlyZXMgdGhlIG1lcmNoYW50J3MgYXV0aG9yaXphdGlvbi4AAAAAAAAPZGVhY3RpdmF0ZV9wbGFuAAAAAAEAAAAAAAAAB3BsYW5faWQAAAAABgAAAAEAAAPpAAAAAgAAAAM=",
        "AAAAAAAAAAAAAAAQZ2V0X3N1YnNjcmlwdGlvbgAAAAEAAAAAAAAABnN1Yl9pZAAAAAAABgAAAAEAAAPpAAAH0AAAAAxTdWJzY3JpcHRpb24AAAAD",
        "AAAAAAAAACxgdHJ1ZWAgaWYgcGxhbnMgY2FuIGJlIGNyZWF0ZWQgd2l0aCBgdG9rZW5gLgAAABBpc190b2tlbl9hbGxvd2VkAAAAAQAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAQAAAAE=",
        "AAAAAAAAALtTZXQgdGhlIGZyZWUtdHJpYWwgbGVuZ3RoIChpbiBzZWNvbmRzKSBmb3IgbmV3IHN1YnNjcmlwdGlvbnMgdG8gYSBwbGFuLgpgMGAgcmVtb3ZlcyB0aGUgdHJpYWwuIFN1YnNjcmlwdGlvbnMgdGhhdCBhbHJlYWR5IGV4aXN0IGtlZXAgdGhlaXIKc2NoZWR1bGUuIFJlcXVpcmVzIHRoZSBtZXJjaGFudCdzIGF1dGhvcml6YXRpb24uAAAAABBzZXRfdHJpYWxfcGVyaW9kAAAAAgAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAAAAAAx0cmlhbF9wZXJpb2QAAAAGAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAAMFFeHRlbmQgdGhlIFRUTCBvZiBhIHN1YnNjcmlwdGlvbiBhbmQgaXRzIHJlZmVyZW5jZWQgcGxhbiB3aXRob3V0IG1vZGlmeWluZwp0aGVpciBzdG9yZWQgdmFsdWVzLiBQZXJtaXNzaW9ubGVzczogYW55b25lICh1c2VycyBvciBrZWVwZXJzKSBtYXkgY2FsbAppdCB0byBwcmV2ZW50IHVudG91Y2hlZCBlbnRyaWVzIGZyb20gZXhwaXJpbmcuAAAAAAAAEWJ1bXBfc3Vic2NyaXB0aW9uAAAAAAAAAQAAAAAAAAAGc3ViX2lkAAAAAAAGAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAAAAAAAARZ2V0X3BlbmRpbmdfYWRtaW4AAAAAAAAAAAAAAQAAA+gAAAAT",
        "AAAAAAAAAS1QYWdpbmF0ZWQgbGlzdCBvZiBzdWJzY3JpcHRpb24gaWRzIGNyZWF0ZWQgYnkgYHN1YnNjcmliZXJgIGluIGNyZWF0aW9uIG9yZGVyLgoKVXNlcyBhIDAtYmFzZWQgYHN0YXJ0YCBvZmZzZXQgYW5kIHJldHVybnMgYXQgbW9zdCBgbGltaXRgIGlkcyAoaW5jbHVkaW5nIGJvdGgKYWN0aXZlIGFuZCBjYW5jZWxsZWQgc3Vic2NyaXB0aW9ucykuIFJldHVybnMgYW4gZW1wdHkgdmVjdG9yIHdoZW4gdGhlCnN1YnNjcmliZXIgaGFzIG5vIHN1YnNjcmlwdGlvbnMsIGBsaW1pdCA9PSAwYCwgb3IgYHN0YXJ0YCBpcyBvdXQgb2YgcmFuZ2UuAAAAAAAAEmxpc3Rfc3Vic2NyaXB0aW9ucwAAAAAAAwAAAAAAAAAKc3Vic2NyaWJlcgAAAAAAEwAAAAAAAAAFc3RhcnQAAAAAAAAEAAAAAAAAAAVsaW1pdAAAAAAAAAQAAAABAAAD6gAAAAY=",
        "AAAAAAAAAAAAAAASc3Vic2NyaXB0aW9uX2NvdW50AAAAAAAAAAAAAQAAAAY=",
        "AAAAAAAAAPZDYXAgdGhlIG51bWJlciBvZiBhY3RpdmUgc3Vic2NyaXB0aW9ucyBhIHBsYW4gYWNjZXB0cy4gYE5vbmVgIHJlbW92ZXMKdGhlIGNhcC4gTG93ZXJpbmcgdGhlIGNhcCBiZWxvdyB0aGUgY3VycmVudCBjb3VudCBuZXZlciBjYW5jZWxzIGFueW9uZTsKaXQgb25seSBibG9ja3MgbmV3IHN1YnNjcmlwdGlvbnMgdW50aWwgZW5vdWdoIHN1YnNjcmliZXJzIGNhbmNlbC4KUmVxdWlyZXMgdGhlIG1lcmNoYW50J3MgYXV0aG9yaXphdGlvbi4AAAAAABNzZXRfbWF4X3N1YnNjcmliZXJzAAAAAAIAAAAAAAAAB3BsYW5faWQAAAAABgAAAAAAAAAPbWF4X3N1YnNjcmliZXJzAAAAA+gAAAAEAAAAAQAAA+kAAAACAAAAAw==",
        "AAAAAAAAAGpOdW1iZXIgb2YgYEFjdGl2ZWAgc3Vic2NyaXB0aW9ucyBvbiBhIHBsYW4sIGFzIGNvdW50ZWQgZm9yCmBtYXhfc3Vic2NyaWJlcnNgLiBSZXR1cm5zIDAgZm9yIHVua25vd24gcGxhbnMuAAAAAAAXYWN0aXZlX3N1YnNjcmliZXJfY291bnQAAAAAAQAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAQ=",
        "AAAAAQAAADBBIHJlY3VycmluZy1wYXltZW50IG9mZmVyIGNyZWF0ZWQgYnkgYSBtZXJjaGFudC4AAAAAAAAABFBsYW4AAAAHAAAAL2BmYWxzZWAgb25jZSB0aGUgbWVyY2hhbnQgZGVhY3RpdmF0ZXMgdGhlIHBsYW4uAAAAAAZhY3RpdmUAAAAAAAEAAAA5QW1vdW50IGNoYXJnZWQgZWFjaCBwZXJpb2QsIGluIHRoZSB0b2tlbidzIHNtYWxsZXN0IHVuaXQuAAAAAAAABmFtb3VudAAAAAAACwAAAFtNYXhpbXVtIG51bWJlciBvZiBhY3RpdmUgc3Vic2NyaXB0aW9ucyB0aGUgcGxhbiBhY2NlcHRzLiBgTm9uZWAgKHRoZQpkZWZhdWx0KSBtZWFucyBubyBjYXAuAAAAAA9tYXhfc3Vic2NyaWJlcnMAAAAD6AAAAAQAAAAkQWNjb3VudCB0aGF0IHJlY2VpdmVzIGV2ZXJ5IHBheW1lbnQuAAAACG1lcmNoYW50AAAAEwAAABhTZWNvbmRzIGJldHdlZW4gY2hhcmdlcy4AAAAGcGVyaW9kAAAAAAAGAAAAHlNFUC00MSB0b2tlbiB1c2VkIGZvciBwYXltZW50LgAAAAAABXRva2VuAAAAAAAAEwAAAHJGcmVlLXRyaWFsIGxlbmd0aCBpbiBzZWNvbmRzIGJlZm9yZSB0aGUgZmlyc3QgY2hhcmdlLiBgMGAgbWVhbnMgbm8KdHJpYWw6IHRoZSBmaXJzdCBwZXJpb2QgaXMgcGFpZCBvbiBgc3Vic2NyaWJlYC4AAAAAAAx0cmlhbF9wZXJpb2QAAAAG",
        "AAAAAQAAACNBIHN1YnNjcmliZXIncyBlbnJvbG1lbnQgaW4gYSBwbGFuLgAAAAAAAAAADFN1YnNjcmlwdGlvbgAAAAUAAAB7TnVtYmVyIG9mIHN1Y2Nlc3NmdWwgcGF5bWVudHMgc28gZmFyIChpbmNsdWRpbmcgdGhlIGZpcnN0KS4gU3RhcnRzIGF0CmAwYCBmb3IgYSBzdWJzY3JpcHRpb24gdGhhdCBiZWdpbnMgd2l0aCBhIGZyZWUgdHJpYWwuAAAAAAdjaGFyZ2VzAAAAAAQAAABETGVkZ2VyIHRpbWVzdGFtcCAoc2Vjb25kcykgZnJvbSB3aGljaCB0aGUgbmV4dCBjaGFyZ2UgbWF5IGJlIHB1bGxlZC4AAAALbmV4dF9jaGFyZ2UAAAAABgAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAAAAAAZzdGF0dXMAAAAAB9AAAAASU3Vic2NyaXB0aW9uU3RhdHVzAAAAAAAAAAAACnN1YnNjcmliZXIAAAAAABM=",
        "AAAAAgAAAAAAAAAAAAAAElN1YnNjcmlwdGlvblN0YXR1cwAAAAAAAgAAAAAAAAAAAAAABkFjdGl2ZQAAAAAAAAAAAAAAAAAJQ2FuY2VsbGVkAAAA",
        "AAAABAAAADdFcnJvcnMgcmV0dXJuZWQgYnkgdGhlIGBzdWJzY3JpcHRpb24tbWFuYWdlcmAgY29udHJhY3QuAAAAAAAAAAAFRXJyb3IAAAAAAAATAAAAJlBsYW4gYW1vdW50IG11c3QgYmUgc3RyaWN0bHkgcG9zaXRpdmUuAAAAAAANSW52YWxpZEFtb3VudAAAAAAAAAEAAAAuUGxhbiBwZXJpb2QgaXMgc2hvcnRlciB0aGFuIGBNSU5fUEVSSU9EX1NFQ1NgLgAAAAAADUludmFsaWRQZXJpb2QAAAAAAAACAAAAIU5vIHBsYW4gZXhpc3RzIHdpdGggdGhlIGdpdmVuIGlkLgAAAAAAAAxQbGFuTm90Rm91bmQAAAADAAAAKVRoZSBwbGFuIHdhcyBkZWFjdGl2YXRlZCBieSBpdHMgbWVyY2hhbnQuAAAAAAAADFBsYW5JbmFjdGl2ZQAAAAQAAABsVGhlIHBsYW4gaGFzIHJlYWNoZWQgaXRzIGBtYXhfc3Vic2NyaWJlcnNgIGNhcC4gKENvZGUgMTY6IGNvZGVzIDEwLTE1CmFyZSByZXNlcnZlZCBieSB0aGUgYWRtaW4vcGF1c2Ugd29yay4pAAAACFBsYW5GdWxsAAAAEAAAAClObyBzdWJzY3JpcHRpb24gZXhpc3RzIHdpdGggdGhlIGdpdmVuIGlkLgAAAAAAABRTdWJzY3JpcHRpb25Ob3RGb3VuZAAAAAUAAAAkVGhlIHN1YnNjcmlwdGlvbiBoYXMgYmVlbiBjYW5jZWxsZWQuAAAAFVN1YnNjcmlwdGlvbk5vdEFjdGl2ZQAAAAAAAAYAAAAfVGhlIG5leHQgY2hhcmdlIGlzIG5vdCBkdWUgeWV0LgAAAAAGTm90RHVlAAAAAAAHAAAARlRoZSB0b2tlbiB0cmFuc2ZlciBmYWlsZWQgKHVzdWFsbHkgaW5zdWZmaWNpZW50IGJhbGFuY2Ugb3IgYWxsb3dhbmNlKS4AAAAAAA1QYXltZW50RmFpbGVkAAAAAAAACAAAACBUaGUgcGxhbiBpcyBhbHJlYWR5IGRlYWN0aXZhdGVkLgAAABNQbGFuQWxyZWFkeUluYWN0aXZlAAAAAAkAAAAsQ29udHJhY3QgYWRtaW4gaGFzIGFscmVhZHkgYmVlbiBpbml0aWFsaXplZC4AAAAXQWRtaW5BbHJlYWR5SW5pdGlhbGl6ZWQAAAAACgAAAChDb250cmFjdCBhZG1pbiBoYXMgbm90IGJlZW4gaW5pdGlhbGl6ZWQuAAAAE0FkbWluTm90SW5pdGlhbGl6ZWQAAAAACwAAACNObyBwZW5kaW5nIGFkbWluIG5vbWluYXRpb24gZXhpc3RzLgAAAAAOTm9QZW5kaW5nQWRtaW4AAAAAAAwAAAAhVGhlIGNvbnRyYWN0IGlzIGN1cnJlbnRseSBwYXVzZWQuAAAAAAAADkNvbnRyYWN0UGF1c2VkAAAAAAANAAAAH1RoZSBjb250cmFjdCBpcyBhbHJlYWR5IHBhdXNlZC4AAAAADUFscmVhZHlQYXVzZWQAAAAAAAAOAAAAG1RoZSBjb250cmFjdCBpcyBub3QgcGF1c2VkLgAAAAAJTm90UGF1c2VkAAAAAAAADwAAADtUaGUgdG9rZW4gaXMgbm90IG9uIHRoZSBhbGxvdy1saXN0LCBzbyBwbGFucyBjYW5ub3QgdXNlIGl0LgAAAAAPVG9rZW5Ob3RBbGxvd2VkAAAAABEAAAAnVGhlIHRva2VuIGlzIGFscmVhZHkgb24gdGhlIGFsbG93LWxpc3QuAAAAABNUb2tlbkFscmVhZHlBbGxvd2VkAAAAABIAAAB9VGhlIG5leHQgY2hhcmdlIGRhdGUgd291bGQgYmUgcGFzdCB0aGUgbGFyZ2VzdCByZXByZXNlbnRhYmxlIGxlZGdlcgp0aW1lc3RhbXAsIHNvIHRoZSBzY2hlZHVsZSBjYW5ub3QgYWR2YW5jZS4gTm8gZnVuZHMgbW92ZS4AAAAAAAAQU2NoZWR1bGVPdmVyZmxvdwAAABM=",
        "AAAABQAAAAAAAAAAAAAAB0NoYXJnZWQAAAAAAQAAAAdjaGFyZ2VkAAAAAAQAAAAAAAAABnN1Yl9pZAAAAAAABgAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAAAAAAB2NoYXJnZXMAAAAABAAAAAAAAAAAAAAAC25leHRfY2hhcmdlAAAAAAYAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAACUNhbmNlbGxlZAAAAAAAAAEAAAAJY2FuY2VsbGVkAAAAAAAAAQAAAAAAAAAGc3ViX2lkAAAAAAAGAAAAAQAAAAI=",
        "AAAABQAAAAAAAAAAAAAAClN1YnNjcmliZWQAAAAAAAEAAAAKc3Vic2NyaWJlZAAAAAAAAwAAAAAAAAAGc3ViX2lkAAAAAAAGAAAAAQAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAAAAAAKc3Vic2NyaWJlcgAAAAAAEwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAC1BsYW5DcmVhdGVkAAAAAAEAAAAMcGxhbl9jcmVhdGVkAAAABQAAAAAAAAAHcGxhbl9pZAAAAAAGAAAAAQAAAAAAAAAIbWVyY2hhbnQAAAATAAAAAAAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAAAAAAGcGVyaW9kAAAAAAAGAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAADFRva2VuQWxsb3dlZAAAAAEAAAANdG9rZW5fYWxsb3dlZAAAAAAAAAEAAAAAAAAABXRva2VuAAAAAAAAEwAAAAEAAAAC",
        "AAAABQAAAAAAAAAAAAAADlRyaWFsUGVyaW9kU2V0AAAAAAABAAAAEHRyaWFsX3BlcmlvZF9zZXQAAAACAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAAAAAAAAx0cmlhbF9wZXJpb2QAAAAGAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAAD1BsYW5EZWFjdGl2YXRlZAAAAAABAAAAEHBsYW5fZGVhY3RpdmF0ZWQAAAABAAAAAAAAAAdwbGFuX2lkAAAAAAYAAAABAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAD1Rva2VuRGlzYWxsb3dlZAAAAAABAAAAEHRva2VuX2Rpc2FsbG93ZWQAAAABAAAAAAAAAAV0b2tlbgAAAAAAABMAAAABAAAAAg==",
        "AAAABQAAAAAAAAAAAAAAEU1heFN1YnNjcmliZXJzU2V0AAAAAAAAAQAAABNtYXhfc3Vic2NyaWJlcnNfc2V0AAAAAAIAAAAAAAAAB3BsYW5faWQAAAAABgAAAAEAAAAAAAAAD21heF9zdWJzY3JpYmVycwAAAAPoAAAABAAAAAAAAAAC" ]),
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
        init_admin: this.txFromJSON<Result<void>>,
        list_plans: this.txFromJSON<Array<u64>>,
        plan_count: this.txFromJSON<u64>,
        allow_token: this.txFromJSON<Result<void>>,
        create_plan: this.txFromJSON<Result<u64>>,
        accept_admin: this.txFromJSON<Result<void>>,
        disallow_token: this.txFromJSON<Result<void>>,
        nominate_admin: this.txFromJSON<Result<void>>,
        deactivate_plan: this.txFromJSON<Result<void>>,
        get_subscription: this.txFromJSON<Result<Subscription>>,
        is_token_allowed: this.txFromJSON<boolean>,
        set_trial_period: this.txFromJSON<Result<void>>,
        bump_subscription: this.txFromJSON<Result<void>>,
        get_pending_admin: this.txFromJSON<Option<string>>,
        list_subscriptions: this.txFromJSON<Array<u64>>,
        subscription_count: this.txFromJSON<u64>,
        set_max_subscribers: this.txFromJSON<Result<void>>,
        active_subscriber_count: this.txFromJSON<u32>
  }
}