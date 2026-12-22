import type { Logger } from "./logger.js";

/** Test network passphrase; the low-balance warning points at friendbot there. */
export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
/** How often the long-running keeper re-checks its balance (#158). */
export const BALANCE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

const STROOPS_PER_XLM = 10_000_000n;

/** Anything that can report an account's native balance, in stroops. */
export interface BalanceSource {
    nativeBalanceStroops(account: string): Promise<bigint>;
}

export interface BalanceCheck {
    account: string;
    balanceXlm: string;
    minBalanceXlm: number;
    low: boolean;
}

/** Stroops as a decimal XLM string without losing precision: 12345678n -> "1.2345678". */
export function formatXlm(stroops: bigint): string {
    const negative = stroops < 0n;
    const abs = negative ? -stroops : stroops;
    const whole = abs / STROOPS_PER_XLM;
    const frac = (abs % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** Whether `stroops` is below `minXlm` (compared in stroops, so 4.9999999 counts). */
export function isBelowMinimum(stroops: bigint, minXlm: number): boolean {
    return stroops < BigInt(Math.round(minXlm * Number(STROOPS_PER_XLM)));
}

/**
 * Read the keeper account's native balance and warn when it is below
 * MIN_BALANCE_XLM (#158). The keeper pays every charge's fee, so an empty
 * account silently stops all charges. The log names the account (its public
 * key) only, never the secret. A failed read is logged and does not stop the
 * keeper.
 */
export async function checkBalance(
    source: BalanceSource,
    account: string,
    minBalanceXlm: number,
    networkPassphrase: string,
    log: Logger,
): Promise<BalanceCheck | null> {
    let stroops: bigint;
    try {
        stroops = await source.nativeBalanceStroops(account);
    } catch (err) {
        log.warn("could not read keeper balance", { account, error: err instanceof Error ? err.message : String(err) });
        return null;
    }
    const check: BalanceCheck = {
        account,
        balanceXlm: formatXlm(stroops),
        minBalanceXlm,
        low: isBelowMinimum(stroops, minBalanceXlm),
    };
    if (check.low) {
        const testnet = networkPassphrase.trim() === TESTNET_PASSPHRASE;
        log.warn("keeper balance is low: charges stop when it cannot pay fees", {
            account,
            balanceXlm: check.balanceXlm,
            minBalanceXlm,
            ...(testnet ? { hint: `fund it from friendbot: https://friendbot.stellar.org/?addr=${account}` } : {}),
        });
    } else {
        log.debug("keeper balance ok", { account, balanceXlm: check.balanceXlm, minBalanceXlm });
    }
    return check;
}
