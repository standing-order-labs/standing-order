/**
 * Optional webhook alert when a subscription keeps failing (#175).
 *
 * Opt-in with WEBHOOK_URL (https only). When a subscription's charge path
 * (is_due or charge) fails FAILURE_ALERT_THRESHOLD ticks in a row (default
 * 5), one JSON POST is sent with exactly three fields: the subscription id,
 * an error code and the keeper's public key. Never the error message, a
 * stack trace, configuration or secrets.
 *
 * Sending never blocks the tick loop: `record` returns immediately and the
 * request runs in the background with a 5 second timeout. At most one alert
 * per subscription per hour. The URL is never logged, only its host.
 */
import { errorMessage } from "./util.js";
import type { Logger } from "./logger.js";

export const DEFAULT_FAILURE_ALERT_THRESHOLD = 5;
export const ALERT_TIMEOUT_MS = 5_000;
export const ALERT_MIN_INTERVAL_MS = 60 * 60 * 1000;

export interface AlertConfig {
    url: URL;
    threshold: number;
}

/** WEBHOOK_URL / FAILURE_ALERT_THRESHOLD, or null when alerts are off. Errors never echo the URL. */
export function alertConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AlertConfig | null {
    const raw = env["WEBHOOK_URL"]?.trim();
    const thresholdRaw = env["FAILURE_ALERT_THRESHOLD"]?.trim();
    let threshold = DEFAULT_FAILURE_ALERT_THRESHOLD;
    if (thresholdRaw) {
        threshold = Number(thresholdRaw);
        if (!Number.isInteger(threshold) || threshold <= 0) {
            throw new Error(`FAILURE_ALERT_THRESHOLD must be a positive integer, got "${thresholdRaw}"`);
        }
    }
    if (!raw) return null;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new Error("WEBHOOK_URL is not a valid URL");
    }
    if (url.protocol !== "https:") {
        throw new Error("WEBHOOK_URL must use https://");
    }
    return { url, threshold };
}

/** What happened to one subscription in one tick. */
export type SubscriptionOutcome = { ok: true } | { ok: false; error: unknown };

/**
 * A short, fixed error code for an alert, derived from the error but never
 * containing its message: a contract error (`Contract#8`), a submission
 * status, or a generic class.
 */
export function alertErrorCode(error: unknown): string {
    const message = errorMessage(error);
    const contract = /Error\((\w+), #?(\w+)\)/.exec(message);
    if (contract) return `${contract[1]}#${contract[2]}`;
    if (/returned TRY_AGAIN_LATER/.test(message)) return "TRY_AGAIN_LATER";
    if (/returned ERROR/.test(message)) return "SEND_ERROR";
    if (/failed on-chain/.test(message)) return "TX_FAILED";
    if (/not confirmed in time/.test(message)) return "TX_TIMEOUT";
    if (/simulation/.test(message)) return "SIMULATION_FAILED";
    return "UNKNOWN";
}

/** The exact JSON body POSTed to WEBHOOK_URL. */
export interface AlertPayload {
    subscriptionId: string;
    errorCode: string;
    keeperPublicKey: string;
}

export interface FailureAlerterDeps {
    fetch?: typeof fetch;
    now?: () => number;
    timeoutMs?: number;
}

export class FailureAlerter {
    private readonly streaks = new Map<string, number>();
    private readonly lastSent = new Map<string, number>();
    private readonly inFlight = new Set<Promise<void>>();
    private readonly fetchFn: typeof fetch;
    private readonly now: () => number;
    private readonly timeoutMs: number;

    constructor(
        private readonly cfg: AlertConfig,
        private readonly keeperPublicKey: string,
        private readonly log: Logger,
        deps: FailureAlerterDeps = {},
    ) {
        this.fetchFn = deps.fetch ?? fetch;
        this.now = deps.now ?? Date.now;
        this.timeoutMs = deps.timeoutMs ?? ALERT_TIMEOUT_MS;
    }

    /** Consecutive failing ticks for a subscription (0 after a success). */
    streak(subId: bigint): number {
        return this.streaks.get(subId.toString()) ?? 0;
    }

    /**
     * Records one tick's outcome for a subscription. Returns at once; an alert,
     * if due, is sent in the background.
     */
    record = (subId: bigint, outcome: SubscriptionOutcome): void => {
        const id = subId.toString();
        if (outcome.ok) {
            this.streaks.delete(id);
            return;
        }
        const streak = (this.streaks.get(id) ?? 0) + 1;
        this.streaks.set(id, streak);
        if (streak < this.cfg.threshold) return;

        const now = this.now();
        const last = this.lastSent.get(id);
        if (last !== undefined && now - last < ALERT_MIN_INTERVAL_MS) return;
        this.lastSent.set(id, now);

        const payload: AlertPayload = {
            subscriptionId: id,
            errorCode: alertErrorCode(outcome.error),
            keeperPublicKey: this.keeperPublicKey,
        };
        const sending = this.send(payload, streak);
        this.inFlight.add(sending);
        void sending.finally(() => this.inFlight.delete(sending));
    };

    /** Waits for alerts still being sent (used on shutdown and in tests). */
    async flush(): Promise<void> {
        await Promise.all([...this.inFlight]);
    }

    private async send(payload: AlertPayload, streak: number): Promise<void> {
        const host = this.cfg.url.host;
        // A plain timer (not AbortSignal.timeout, whose timer is unref'd) so the
        // timeout fires even when nothing else keeps the process alive.
        const controller = new AbortController();
        const timer = setTimeout(
            () => controller.abort(new DOMException("webhook request timed out", "TimeoutError")),
            this.timeoutMs,
        );
        try {
            const res = await this.fetchFn(this.cfg.url, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
                signal: controller.signal,
                redirect: "error",
            });
            if (!res.ok) {
                this.log.warn("failure alert rejected by webhook", {
                    subId: payload.subscriptionId,
                    host,
                    status: res.status,
                });
                return;
            }
            this.log.info("failure alert sent", {
                subId: payload.subscriptionId,
                errorCode: payload.errorCode,
                failures: streak,
                host,
            });
        } catch (err) {
            // Only the error's name: fetch errors can embed the request URL.
            const reason = err instanceof Error ? err.name : "Error";
            this.log.warn("failure alert could not be sent", { subId: payload.subscriptionId, host, reason });
        } finally {
            clearTimeout(timer);
        }
    }
}
