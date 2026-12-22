export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function errorMessage(err: unknown): string {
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
