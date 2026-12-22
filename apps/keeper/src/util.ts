export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// Stellar secret seeds: "S" followed by 55 base32 characters (RFC 4648,
// upper-case alphabet without padding). Matched globally so a seed embedded
// inside a longer string (e.g. a transaction envelope error) is still caught.
const SECRET_SEED_PATTERN = /S[A-Z2-7]{55}/g;

/** Replace any Stellar secret-seed-shaped substring with "[redacted]". */
export function redactSecrets(value: string): string {
    return value.replace(SECRET_SEED_PATTERN, "[redacted]");
}

function rawErrorMessage(err: unknown): string {
    if (err instanceof Error) {
        return err.message;
    }
    if (typeof err === "object" && err !== null && "message" in err) {
        const msg = (err as { message?: unknown }).message;
        if (typeof msg === "string" && msg.length > 0) {
            return msg;
        }
    }
    return String(err);
}

/** The message of any thrown value, with secret seeds redacted. */
export function errorMessage(err: unknown): string {
    return redactSecrets(rawErrorMessage(err));
}

/**
 * `Error::NotDue` (code 7) in `contracts/subscription-manager/src/errors.rs`.
 * `charge` is permissionless, so two keepers racing the same subscription is
 * expected: the loser's `charge` call reverts with this error once the
 * winner's has already advanced `next_charge`. That is harmless and not a
 * real failure.
 */
const NOT_DUE_CONTRACT_ERROR_CODE = 7;

/**
 * True when `err` is the contract reverting with `Error::NotDue`.
 *
 * Soroban renders a contract revert inside the thrown error's message as
 * `Error(Contract, #<code>)` (some SDK/host versions omit the `#`), whether
 * the revert surfaced during simulation (`prepareTransaction`, the common
 * case here since `charge` is always simulated before being submitted) or
 * from a submitted transaction's result. This matches that exact code so
 * only a `NotDue` revert is treated as benign; any other contract error or
 * network failure still counts as a real failure.
 */
export function isNotDueError(err: unknown): boolean {
    const message = errorMessage(err);
    return new RegExp(`Error\\(Contract,\\s*#?${NOT_DUE_CONTRACT_ERROR_CODE}\\)`).test(message);
}
