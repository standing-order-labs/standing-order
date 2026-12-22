import { FailureAlerter, alertConfigFromEnv } from "./alerts.js";
import { buildInfo, buildInfoFields } from "./build-info.js";
import { StellarChain, type KeeperChain } from "./chain.js";
import { parseFlags } from "./cli.js";
import { loadConfig } from "./config.js";
import { reconcile, tick } from "./keeper.js";
import { logger } from "./logger.js";
import { loadState, saveState } from "./state.js";
import { errorMessage, sleep } from "./util.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const flags = parseFlags(process.argv.slice(2));
  const effectiveDryRun = flags.dryRun || cfg.dryRun;
  const chain = new StellarChain(cfg);
  const alertCfg = alertConfigFromEnv();
  const alerter = alertCfg ? new FailureAlerter(alertCfg, chain.publicKey, logger) : null;

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      logger.info("shutdown requested", { signal });
      stopping = true;
    });
  }

  const state = await loadState(flags.statePath);
  logger.info("keeper started", {
    ...buildInfoFields(buildInfo()),
    contract: cfg.contractId,
    keeper: chain.publicKey,
    dryRun: effectiveDryRun,
    once: flags.once,
    cursor: state.cursor,
    candidates: state.candidates.length,
    statePath: flags.statePath,
    // Only the webhook's host is logged, never the full URL.
    ...(alertCfg ? { failureAlerts: { host: alertCfg.url.host, threshold: alertCfg.threshold } } : {}),
  });

  if (flags.reconcile) {
    await reconcile(chain as StellarChain & KeeperChain & { subscriptionCount(): Promise<bigint> }, state, logger);
    await saveState(flags.statePath, state);
  }

  do {
    try {
      const result = await tick(chain, state, { ...cfg, dryRun: effectiveDryRun }, logger, {
        forceBackfill: flags.forceBackfill,
        ...(alerter ? { onOutcome: alerter.record } : {}),
      });
      await saveState(flags.statePath, state);
      logger.info("tick complete", { ...result });
    } catch (err) {
      logger.error("tick failed", { error: errorMessage(err) });
    }
    if (flags.once || stopping) {
      break;
    }
    await sleep(cfg.pollIntervalMs);
  } while (!stopping);

  await saveState(flags.statePath, state).catch(() => undefined);
  await alerter?.flush();
  logger.info("keeper stopped", { cursor: state.cursor });
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(1);
});
