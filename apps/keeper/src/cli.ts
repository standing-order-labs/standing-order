export interface CliFlags {
    once: boolean;
    reconcile: boolean;
    forceBackfill: boolean;
    dryRun: boolean;
    /** With --once: print the tick result as JSON on the last line (#160). */
    jsonSummary: boolean;
    statePath: string;
}

export function parseFlags(argv: string[]): CliFlags {
    const statePath = process.env["KEEPER_STATE_PATH"]?.trim() || `${process.cwd()}/.keeper-state.json`;
    return {
        once: argv.includes("--once"),
        reconcile: argv.includes("--reconcile"),
        forceBackfill: argv.includes("--force-backfill"),
        dryRun: argv.includes("--dry-run"),
        jsonSummary: argv.includes("--json-summary"),
        statePath,
    };
}
