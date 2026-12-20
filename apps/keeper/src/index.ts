import { StellarChain, type KeeperChain } from "./chain.js";
import { parseFlags } from "./cli.js";
import { ConfigError, loadConfig } from "./config.js";
import { reconcile, tick, type TickResult } from "./keeper.js";
import { logger } from "./logger.js";
import { EXIT_CONFIG_ERROR, backoffCapTicks, exitCodeFor, jitteredDelay } from "./policy.js";
import { loadState, saveState } from "./state.js";
import { errorMessage, sleep } from "./util.js";

async function main(): Promise<number> {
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

  let lastResult: TickResult | null = null;
  do {
    try {
      const result = await tick(chain, state, { ...cfg, dryRun: effectiveDryRun }, logger, {
        forceBackfill: flags.forceBackfill,
        failureThreshold: cfg.failureThreshold,
        backoffCapTicks: backoffCapTicks(cfg.pollIntervalMs),
      });
      await saveState(flags.statePath, state);
      logger.info("tick complete", { ...result });
      lastResult = result;
    } catch (err) {
      lastResult = null;
      logger.error("tick failed", { error: errorMessage(err) });
    }
    if (flags.once || stopping) {
      break;
    }
    // Jittered so keepers started together drift apart (#162).
    await sleep(jitteredDelay(cfg.pollIntervalMs, cfg.pollJitterPercent));
  } while (!stopping);

  await saveState(flags.statePath, state).catch(() => undefined);
  logger.info("keeper stopped", { cursor: state.cursor });
  // Only --once reports the pass's outcome (#159); a long-running keeper that
  // was asked to stop has done what it should.
  return flags.once ? exitCodeFor(lastResult) : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    logger.error("fatal", { error: errorMessage(err) });
    process.exit(err instanceof ConfigError ? EXIT_CONFIG_ERROR : 1);
  },
);
