import { StellarChain, type KeeperChain } from "./chain.js";
import { parseFlags } from "./cli.js";
import { loadConfig } from "./config.js";
import { heartbeatPath, touchHeartbeat } from "./heartbeat.js";
import { reconcile, tick } from "./keeper.js";
import { logger } from "./logger.js";
import { loadState, saveState } from "./state.js";
import { errorMessage, sleep } from "./util.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const flags = parseFlags(process.argv.slice(2));
  const effectiveDryRun = flags.dryRun || cfg.dryRun;
  const chain = new StellarChain(cfg);

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      logger.info("shutdown requested", { signal });
      stopping = true;
    });
  }

  const state = await loadState(flags.statePath);
  logger.info("keeper started", {
    contract: cfg.contractId,
    keeper: chain.publicKey,
    dryRun: effectiveDryRun,
    once: flags.once,
    cursor: state.cursor,
    candidates: state.candidates.length,
    statePath: flags.statePath,
  });

  if (flags.reconcile) {
    await reconcile(chain as StellarChain & KeeperChain & { subscriptionCount(): Promise<bigint> }, state, logger);
    await saveState(flags.statePath, state);
  }

  do {
    try {
      const result = await tick(chain, state, { ...cfg, dryRun: effectiveDryRun }, logger, {
        forceBackfill: flags.forceBackfill,
      });
      await saveState(flags.statePath, state);
      logger.info("tick complete", { ...result });
    } catch (err) {
      logger.error("tick failed", { error: errorMessage(err) });
    }
    // Liveness for the container HEALTHCHECK: the loop is still turning.
    await touchHeartbeat(heartbeatPath()).catch((err) => logger.warn("heartbeat write failed", { error: errorMessage(err) }));
    if (flags.once || stopping) {
      break;
    }
    await sleep(cfg.pollIntervalMs);
  } while (!stopping);

  await saveState(flags.statePath, state).catch(() => undefined);
  logger.info("keeper stopped", { cursor: state.cursor });
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(1);
});
