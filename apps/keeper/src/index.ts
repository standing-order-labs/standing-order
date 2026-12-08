import { StellarChain, type KeeperChain } from "./chain.js";
import { loadConfig, type Config } from "./config.js";
import { reconcile, tick } from "./keeper.js";
import { logger } from "./logger.js";
import { loadState, saveState } from "./state.js";
import { errorMessage, sleep } from "./util.js";

interface CliFlags {
  once: boolean;
  reconcile: boolean;
  forceBackfill: boolean;
  statePath: string;
}

function parseFlags(argv: string[], cfg: Config): CliFlags {
  const statePath =
    process.env["KEEPER_STATE_PATH"]?.trim() || `${process.cwd()}/.keeper-state.json`;
  return {
    once: argv.includes("--once"),
    reconcile: argv.includes("--reconcile"),
    forceBackfill: argv.includes("--force-backfill"),
    statePath,
  };
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const flags = parseFlags(process.argv.slice(2), cfg);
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
    dryRun: cfg.dryRun,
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
      const result = await tick(chain, state, cfg, logger, {
        forceBackfill: flags.forceBackfill,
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
  logger.info("keeper stopped", { cursor: state.cursor });
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(1);
});
