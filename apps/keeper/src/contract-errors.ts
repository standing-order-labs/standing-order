/**
 * `subscription-manager` error codes, as declared in
 * `contracts/subscription-manager/src/errors.rs` (`#[contracterror]`).
 * `contract-errors.test.ts` fails if this table and the contract drift apart.
 */
export const CONTRACT_ERRORS: Readonly<Record<number, string>> = {
    1: "InvalidAmount",
    2: "InvalidPeriod",
    3: "PlanNotFound",
    4: "PlanInactive",
    5: "SubscriptionNotFound",
    6: "SubscriptionNotActive",
    7: "NotDue",
    8: "PaymentFailed",
    9: "PlanAlreadyInactive",
    10: "AdminAlreadyInitialized",
    11: "AdminNotInitialized",
    12: "NoPendingAdmin",
    13: "ContractPaused",
    14: "AlreadyPaused",
    15: "NotPaused",
    16: "PlanFull",
    17: "TokenNotAllowed",
    18: "TokenAlreadyAllowed",
    19: "ScheduleOverflow",
    20: "DuplicateActiveSubscription",
    21: "BatchTooLarge",
    22: "SubscriberMismatch",
    23: "NoPendingMerchant",
    24: "NomineeIsMerchant",
};

/** The error a failed simulation reports, e.g. `Error(Contract, #8)`. */
export interface SimulationErrorCode {
    /** `"Contract#8"` for contract errors, otherwise the host error type and code, e.g. `"Budget#ExceededLimit"`. */
    code: string;
    /** Contract error name from `CONTRACT_ERRORS`, when the code is a known contract error. */
    name?: string;
}

/**
 * Pulls the error code out of a simulation error string. Soroban RPC returns
 * text like `HostError: Error(Contract, #8)\n\nEvent log (newest first): ...`;
 * returns `undefined` when no `Error(type, code)` is present.
 */
export function parseSimulationError(error: string): SimulationErrorCode | undefined {
    const match = /Error\((\w+), #?(\w+)\)/.exec(error);
    if (!match) return undefined;
    const [, type, value] = match as unknown as [string, string, string];
    const code = `${type}#${value}`;
    const name = type === "Contract" && /^\d+$/.test(value) ? CONTRACT_ERRORS[Number(value)] : undefined;
    return name ? { code, name } : { code };
}

/** First line of a simulation error, without the (long) diagnostic event log. */
export function firstLine(error: string): string {
    return error.split("\n", 1)[0]!.trim();
}
