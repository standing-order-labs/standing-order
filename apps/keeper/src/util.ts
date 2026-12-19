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

export function errorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return redactSecrets(message);
}
