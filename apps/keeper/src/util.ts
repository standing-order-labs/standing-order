export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Spread `baseMs` by up to `jitterPercent` (0..50) in either direction, so
 * keepers started together do not wake at the same instant. `random` is
 * injectable so tests are deterministic.
 */
export function jitteredDelay(
  baseMs: number,
  jitterPercent: number,
  random: () => number = Math.random,
): number {
  if (jitterPercent <= 0) {
    return baseMs;
  }
  const spread = baseMs * (jitterPercent / 100);
  return Math.round(baseMs + (random() * 2 - 1) * spread);
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
