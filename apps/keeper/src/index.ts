import { StellarChain, type KeeperChain } from "./chain.js";
import { parseFlags } from "./cli.js";
import { createStartupSummary, loadConfig } from "./config.js";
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
  let shutdownTimer: NodeJS.Timeout | undefined;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      if (stopping) {
        logger.error("second shutdown signal received; forcing exit", { signal });
        process.exit(1);
      }
      logger.info("shutdown requested", { signal });
      stopping = true;
      logger.info("shutdown grace period started", { seconds: cfg.shutdownGraceSeconds });
      shutdownTimer = setTimeout(() => {
        logger.error("shutdown grace period exceeded; forcing exit", {
          seconds: cfg.shutdownGraceSeconds,
        });
        process.exit(1);
      }, cfg.shutdownGraceSeconds * 1000);
    });
  }

  const state = await loadState(flags.statePath);
  logger.info("keeper configuration", {
    ...createStartupSummary({ ...cfg, dryRun: effectiveDryRun }, flags.statePath),
  });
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

  while (!stopping) {
    try {
      const result = await tick(chain, state, { ...cfg, dryRun: effectiveDryRun }, logger, {
        forceBackfill: flags.forceBackfill,
        shouldStop: () => stopping,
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
  }

  if (shutdownTimer !== undefined) {
    clearTimeout(shutdownTimer);
  }
  await saveState(flags.statePath, state).catch(() => undefined);
  logger.info("keeper stopped", { cursor: state.cursor });
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(1);
});
