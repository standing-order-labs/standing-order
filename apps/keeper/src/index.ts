import { StellarChain } from "./chain.js";
import { loadConfig } from "./config.js";
import { tick } from "./keeper.js";
import { logger } from "./logger.js";
import { errorMessage, sleep } from "./util.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const once = process.argv.includes("--once");
  const chain = new StellarChain(cfg);

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      logger.info("shutdown requested", { signal });
      stopping = true;
    });
  }

  logger.info("keeper started", {
    contract: cfg.contractId,
    keeper: chain.publicKey,
    dryRun: cfg.dryRun,
    once,
  });

  do {
    try {
      const result = await tick(chain, cfg, logger);
      logger.info("tick complete", { ...result });
    } catch (err) {
      logger.error("tick failed", { error: errorMessage(err) });
    }
    if (once || stopping) {
      break;
    }
    await sleep(cfg.pollIntervalMs);
  } while (!stopping);

  logger.info("keeper stopped");
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(1);
});
