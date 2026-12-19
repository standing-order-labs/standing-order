export interface CliFlags {
  once: boolean;
  reconcile: boolean;
  forceBackfill: boolean;
  dryRun: boolean;
  statePath: string;
}

/** Exit code for a completed pass: 1 when any check or charge failed. */
export function exitCodeFor(result: { failed: number }): number {
  return result.failed > 0 ? 1 : 0;
}

export function parseFlags(argv: string[]): CliFlags {
  const statePath =
    process.env["KEEPER_STATE_PATH"]?.trim() || `${process.cwd()}/.keeper-state.json`;
  return {
    once: argv.includes("--once"),
    reconcile: argv.includes("--reconcile"),
    forceBackfill: argv.includes("--force-backfill"),
    dryRun: argv.includes("--dry-run"),
    statePath,
  };
}
