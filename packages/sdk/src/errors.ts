// Named errors for the subscription-manager contract (#187).
//
// The codes mirror contracts/subscription-manager/src/errors.rs. They are kept
// here, not read from ./generated, because the generated `Errors` table lags
// behind the contract until bindings are regenerated. test/errors.test.mjs
// fails if this table and errors.rs ever disagree.

/** Contract error codes by name, exactly as in `errors.rs`. */
export const ContractErrorCode = {
  InvalidAmount: 1,
  InvalidPeriod: 2,
  PlanNotFound: 3,
  PlanInactive: 4,
  SubscriptionNotFound: 5,
  SubscriptionNotActive: 6,
  NotDue: 7,
  PaymentFailed: 8,
  PlanAlreadyInactive: 9,
  // 10 (AdminAlreadyInitialized) is retired and never reused.
  AdminNotInitialized: 11,
  NoPendingAdmin: 12,
  ContractPaused: 13,
  AlreadyPaused: 14,
  NotPaused: 15,
  PlanFull: 16,
  TokenNotAllowed: 17,
  TokenAlreadyAllowed: 18,
  ScheduleOverflow: 19,
  DuplicateActiveSubscription: 20,
  BatchTooLarge: 21,
  SubscriberMismatch: 22,
  NoPendingMerchant: 23,
  NomineeIsMerchant: 24,
  IdExhausted: 25,
  SelfSubscription: 26,
} as const;

export type ContractErrorName = keyof typeof ContractErrorCode;

const NAME_BY_CODE = new Map<number, ContractErrorName>(
  (Object.entries(ContractErrorCode) as [ContractErrorName, number][]).map(([name, code]) => [code, name]),
);

/** A contract failure with its `errors.rs` name and numeric code. */
export class StandingOrderError extends Error {
  readonly code: number;
  readonly errorName: ContractErrorName;

  constructor(errorName: ContractErrorName, options?: { cause?: unknown }) {
    super(`${errorName} (contract error #${ContractErrorCode[errorName]})`, options);
    this.name = "StandingOrderError";
    this.errorName = errorName;
    this.code = ContractErrorCode[errorName];
  }
}

/** The contract error name for a numeric code, or `undefined` if unknown. */
export function contractErrorName(code: number): ContractErrorName | undefined {
  return NAME_BY_CODE.get(code);
}

// Soroban reports contract errors as `Error(Contract, #7)` in simulation and
// submission failures.
const CONTRACT_ERROR_RE = /Error\(Contract,\s*#(\d+)\)/;

function codeFrom(err: unknown): number | undefined {
  if (typeof err === "number") return err;
  if (err === null || err === undefined) return undefined;
  if (typeof err === "object") {
    const o = err as { code?: unknown; message?: unknown };
    // A generated client's `result.unwrapErr()` is `{ message: "NotDue" }`.
    if (typeof o.message === "string" && o.message in ContractErrorCode) {
      return ContractErrorCode[o.message as ContractErrorName];
    }
    if (typeof o.code === "number" && NAME_BY_CODE.has(o.code)) return o.code;
  }
  const text = err instanceof Error ? `${err.message}\n${String(err.cause ?? "")}` : String(err);
  const match = CONTRACT_ERROR_RE.exec(text);
  return match ? Number(match[1]) : undefined;
}

/**
 * Convert an SDK or RPC error into a {@link StandingOrderError}.
 *
 * Accepts a thrown error (simulation or submission failure), the value of
 * `result.unwrapErr()` from the generated client, or a bare numeric code.
 * Anything that is not a known contract error is returned unchanged.
 */
export function toNamedError<T>(err: T): StandingOrderError | T {
  if (err instanceof StandingOrderError) return err;
  const code = codeFrom(err);
  const name = code === undefined ? undefined : NAME_BY_CODE.get(code);
  return name ? new StandingOrderError(name, { cause: err }) : err;
}

/** `true` if `err` is a {@link StandingOrderError}, optionally with the given name. */
export function isContractError(err: unknown, name?: ContractErrorName): err is StandingOrderError {
  return err instanceof StandingOrderError && (name === undefined || err.errorName === name);
}
