export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
