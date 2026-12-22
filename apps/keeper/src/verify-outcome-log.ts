import { verifyOutcomeLog } from "./outcomes.js";

async function main(): Promise<void> {
    const path = process.argv[2];
    if (!path) {
        console.error("Usage: npm run verify-outcome-log -w apps/keeper -- <path-to-outcome-log>");
        process.exitCode = 1;
        return;
    }

    const result = await verifyOutcomeLog(path);
    console.log(
        JSON.stringify(
            {
                path,
                totalLines: result.totalLines,
                verifiedLines: result.verifiedLines,
                ok: result.ok,
                failures: result.failures,
            },
            null,
            2,
        ),
    );
    if (!result.ok) {
        process.exitCode = 1;
    }
}

main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
});
