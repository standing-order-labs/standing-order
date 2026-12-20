export interface CliFlags {
  once: boolean;
  reconcile: boolean;
  forceBackfill: boolean;
  dryRun: boolean;
  statePath: string;
}

export function exitCodeFor(result: { failed: number }): 0 | 1 {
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
