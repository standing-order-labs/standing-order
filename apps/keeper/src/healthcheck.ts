/**
 * Container health check (#167): exits 0 when the keeper's heartbeat file was
 * touched within three poll intervals, 1 otherwise. Used by the Docker
 * `HEALTHCHECK`; reads `KEEPER_HEARTBEAT_PATH` and `POLL_INTERVAL_SECONDS`
 * from the same environment as the keeper. Prints no configuration values.
 */
import { checkHeartbeat } from "./heartbeat.js";

checkHeartbeat()
    .then((status) => {
        if (status.healthy) {
            console.log(`healthy: last tick ${Math.round(status.ageMs / 1000)}s ago`);
            process.exit(0);
        }
        console.log(`unhealthy: ${status.reason}`);
        process.exit(1);
    })
    .catch((err: unknown) => {
        console.log(`unhealthy: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
    });
