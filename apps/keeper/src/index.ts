import { StellarChain, type KeeperChain } from "./chain.js";
import { parseFlags } from "./cli.js";
import { loadConfig } from "./config.js";
import { BALANCE_CHECK_INTERVAL_MS, checkBalance } from "./balance.js";
import { reconcile, tick, type TickResult } from "./keeper.js";
import { logger } from "./logger.js";
import { NetworkMismatchError, assertSameNetwork } from "./network.js";
import { loadState, saveState } from "./state.js";
import { formatSummary } from "./summary.js";
import { errorMessage, sleep } from "./util.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  logger.level = cfg.logLevel;
  const flags = parseFlags(process.argv.slice(2));
  const effectiveDryRun = flags.dryRun || cfg.dryRun;
  const chain = new StellarChain(cfg);

  // Before anything is signed: the RPC must serve the network we sign for (#157).
  await assertSameNetwork(chain, cfg.networkPassphrase);

  // Fees come out of the keeper's own account; warn before it runs dry (#158).
  const watchBalance = () =>
    checkBalance(chain, chain.publicKey, cfg.minBalanceXlm, cfg.networkPassphrase, logger);
  await watchBalance();
  const balanceTimer = flags.once ? undefined : setInterval(() => void watchBalance(), BALANCE_CHECK_INTERVAL_MS);
  balanceTimer?.unref();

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
  let lastError: string | undefined;
  do {
    try {
      const result = await tick(chain, state, { ...cfg, dryRun: effectiveDryRun }, logger, {
        forceBackfill: flags.forceBackfill,
      });
      await saveState(flags.statePath, state);
      logger.info("tick complete", { ...result });
      lastResult = result;
      lastError = undefined;
    } catch (err) {
      lastError = errorMessage(err);
      logger.error("tick failed", { error: lastError });
    }
    if (flags.once || stopping) {
      break;
    }
    await sleep(cfg.pollIntervalMs);
  } while (!stopping);

  if (balanceTimer) clearInterval(balanceTimer);
  await saveState(flags.statePath, state).catch(() => undefined);
  logger.info("keeper stopped", { cursor: state.cursor });
  // Last, after every log line, so `tail -n 1` is the summary (#160).
  if (flags.once && flags.jsonSummary) {
    process.stdout.write(`${formatSummary(lastResult, lastError)}\n`);
  }
}

main().catch((err) => {
  logger.error("fatal", { error: errorMessage(err) });
  process.exit(err instanceof NetworkMismatchError ? err.exitCode : 1);
});
