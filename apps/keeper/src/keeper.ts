import type { KeeperChain } from "./chain.js";
import type { Config } from "./config.js";
import type { Logger } from "./logger.js";
import { errorMessage } from "./util.js";

export interface TickResult {
  checked: number;
  due: number;
  charged: number;
  failed: number;
}

/**
 * One keeper pass: scan subscription ids 1..count, and call `charge` for every
 * subscription that `is_due`. Failures on one subscription never stop the pass.
 */
export async function tick(
  chain: KeeperChain,
  cfg: Pick<Config, "maxChargesPerTick" | "dryRun">,
  log: Logger,
): Promise<TickResult> {
  const result: TickResult = { checked: 0, due: 0, charged: 0, failed: 0 };
  const count = await chain.subscriptionCount();

  for (let subId = 1n; subId <= count; subId++) {
    if (result.charged >= cfg.maxChargesPerTick) {
      log.info("charge limit reached for this tick", { limit: cfg.maxChargesPerTick });
      break;
    }
    result.checked++;

    let due: boolean;
    try {
      due = await chain.isDue(subId);
    } catch (err) {
      result.failed++;
      log.warn("is_due check failed", { subId, error: errorMessage(err) });
      continue;
    }
    if (!due) {
      continue;
    }
    result.due++;

    if (cfg.dryRun) {
      log.info("dry run: subscription is due", { subId });
      continue;
    }

    try {
      const hash = await chain.charge(subId);
      result.charged++;
      log.info("charged subscription", { subId, hash });
    } catch (err) {
      result.failed++;
      log.warn("charge failed", { subId, error: errorMessage(err) });
    }
  }

  return result;
}
