import { StellarChain } from "./chain.js";
import { parseFlags } from "./cli.js";
import { loadConfig } from "./config.js";
import { openContracts, reconcileAll, runPass } from "./contracts.js";
import { logger } from "./logger.js";
import { saveState } from "./state.js";
import { errorMessage, sleep } from "./util.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const flags = parseFlags(process.argv.slice(2));
  const effectiveDryRun = flags.dryRun || cfg.dryRun;
  // One chain client per contract, all paying fees from the same keeper account.
  const makeChain = (contractId: string) => new StellarChain({ ...cfg, contractId });
  const keeperPublicKey = makeChain(cfg.contractId).publicKey;

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      logger.info("shutdown requested", { signal });
      stopping = true;
    });
  }

  const contracts = await openContracts(cfg.contractIds, flags.statePath, cfg.perContractState, makeChain, logger);
  for (const c of contracts) {
    c.log.info("keeper started", {
      keeper: keeperPublicKey,
      dryRun: effectiveDryRun,
      once: flags.once,
      cursor: c.state.cursor,
      candidates: c.state.candidates.length,
      statePath: c.statePath,
    });
  }

  if (flags.reconcile) {
    await reconcileAll(contracts);
  }

  do {
    // Each contract's tick and save are isolated: one failing doesn't stop the others.
    await runPass(contracts, { ...cfg, dryRun: effectiveDryRun }, { forceBackfill: flags.forceBackfill });
    if (flags.once || stopping) {
      break;
    }
    await sleep(cfg.pollIntervalMs);
  } while (!stopping);

  for (const c of contracts) {
    await saveState(c.statePath, c.state).catch(() => undefined);
    c.log.info("keeper stopped", { cursor: c.state.cursor });
  }
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(1);
});
