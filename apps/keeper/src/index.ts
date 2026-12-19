import { StellarChain, type KeeperChain } from "./chain.js";
import { exitCodeFor, parseFlags } from "./cli.js";
import { loadConfig, type Config } from "./config.js";
import { reconcile, tick } from "./keeper.js";
import { logger } from "./logger.js";
import { loadState, saveState } from "./state.js";
import { errorMessage, sleep } from "./util.js";

function loadConfigOrExit(): Config {
  try {
    return loadConfig();
  } catch (err) {
    logger.error("invalid configuration", { error: errorMessage(err) });
    process.exit(2);
  }
}

async function main(): Promise<void> {
  const cfg = loadConfigOrExit();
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

  let exitCode = 0;
  do {
    try {
      const result = await tick(chain, state, { ...cfg, dryRun: effectiveDryRun }, logger, {
        forceBackfill: flags.forceBackfill,
      });
      await saveState(flags.statePath, state);
      logger.info("tick complete", { ...result });
      exitCode = exitCodeFor(result);
    } catch (err) {
      logger.error("tick failed", { error: errorMessage(err) });
      exitCode = 1;
    }
    if (flags.once || stopping) {
      break;
    }
    await sleep(cfg.pollIntervalMs);
  } while (!stopping);

  await saveState(flags.statePath, state).catch(() => undefined);
  logger.info("keeper stopped", { cursor: state.cursor });
  if (flags.once) {
    process.exitCode = exitCode;
  }
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(1);
});
