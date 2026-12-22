import type { KeeperChain } from "./chain.js";
import type { Logger } from "./logger.js";
import { errorMessage } from "./util.js";

/** What dry-run mode concluded for one due subscription. */
export type DryRunOutcome = "would-succeed" | "would-fail" | "unknown";

/**
 * Dry-run handling of a due subscription (#171): simulate the same `charge`
 * call a real pass would submit and log the expected result. Nothing is
 * signed or sent. Chains without `simulateCharge` (simple fakes) fall back to
 * logging that the subscription is due.
 */
export async function reportDryRunCharge(chain: KeeperChain, subId: bigint, log: Logger): Promise<DryRunOutcome> {
    if (!chain.simulateCharge) {
        log.info("dry run: subscription is due", { subId });
        return "unknown";
    }
    try {
        const sim = await chain.simulateCharge(subId);
        if (sim.ok) {
            log.info("dry run: charge would succeed", { subId, minResourceFee: sim.minResourceFee });
            return "would-succeed";
        }
        log.warn("dry run: charge would fail", {
            subId,
            ...(sim.code ? { code: sim.code } : {}),
            ...(sim.name ? { reason: sim.name } : {}),
            error: sim.error,
        });
        return "would-fail";
    } catch (err) {
        // The simulation itself could not run (RPC down, account missing...).
        log.warn("dry run: charge simulation failed", { subId, error: errorMessage(err) });
        return "unknown";
    }
}
