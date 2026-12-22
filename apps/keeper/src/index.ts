import { realpathSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FailureAlerter, alertConfigFromEnv } from "./alerts.js";
import { buildInfo, buildInfoFields } from "./build-info.js";
import { StellarChain } from "./chain.js";
import { parseFlags } from "./cli.js";
import { BALANCE_CHECK_INTERVAL_MS, checkBalance } from "./balance.js";
import { ConfigError, createStartupSummary, loadConfig } from "./config.js";
import { openContracts, reconcileAll, runPass, statePathFor, summarizePass } from "./contracts.js";
import { heartbeatPath, touchHeartbeat } from "./heartbeat.js";
import type { TickResult } from "./keeper.js";
import { logger, type Logger } from "./logger.js";
import { NetworkMismatchError, assertSameNetwork } from "./network.js";
import { EXIT_CONFIG_ERROR, backoffCapTicks, exitCodeFor, jitteredDelay } from "./policy.js";
import { saveState } from "./state.js";
import { formatSummary } from "./summary.js";
import { createOutcomeLogger } from "./outcomes.js";
import { errorMessage, sleep } from "./util.js";

export interface HealthSnapshot {
    healthy: boolean;
    reason?: string;
    startedAt: string;
    lastTickAt: string | null;
    lastTick: TickResult | null;
}

export interface HealthServerHandle {
    server: Server;
    url: string;
    port: number;
    close(): Promise<void>;
}

/** Tracks keeper liveness and latest tick outcome without exposing secrets. */
export class HealthTracker {
    readonly startedAt = new Date().toISOString();
    private lastTickAt: string | null = null;
    private lastTick: TickResult | null = null;
    private lastError: string | null = null;
    private stopping = false;

    recordTickSuccess(result: TickResult): void {
        this.lastTickAt = new Date().toISOString();
        this.lastTick = result;
        this.lastError = null;
    }

    recordTickFailure(err: unknown): void {
        this.lastTickAt = new Date().toISOString();
        this.lastError = errorMessage(err);
    }

    markStopping(): void {
        this.stopping = true;
    }

    snapshot(): HealthSnapshot {
        if (this.stopping) {
            return {
                healthy: false,
                reason: "shutting down",
                startedAt: this.startedAt,
                lastTickAt: this.lastTickAt,
                lastTick: this.lastTick,
            };
        }
        if (this.lastError !== null) {
            return {
                healthy: false,
                reason: this.lastError,
                startedAt: this.startedAt,
                lastTickAt: this.lastTickAt,
                lastTick: this.lastTick,
            };
        }
        return {
            healthy: true,
            startedAt: this.startedAt,
            lastTickAt: this.lastTickAt,
            lastTick: this.lastTick,
        };
    }
}

/**
 * Expose an HTTP `/healthz` endpoint returning 200 while healthy and 503 when
 * unhealthy or shutting down.
 */
export async function startHealthServer(
    host: string,
    port: number,
    getSnapshot: () => HealthSnapshot,
    log: Logger,
): Promise<HealthServerHandle> {
    const server = createServer((req, res) => {
        const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
        if (pathname !== "/healthz") {
            res.writeHead(404, { "Content-Type": "application/json" });
            if (req.method === "HEAD") {
                res.end();
            } else {
                res.end(JSON.stringify({ error: "not found" }));
            }
            return;
        }

        if (req.method !== "GET" && req.method !== "HEAD") {
            res.writeHead(405, { "Content-Type": "application/json", Allow: "GET, HEAD" });
            res.end(JSON.stringify({ error: "method not allowed" }));
            return;
        }

        const snap = getSnapshot();
        const statusCode = snap.healthy ? 200 : 503;
        const payload = {
            status: snap.healthy ? "ok" : "unhealthy",
            ...(snap.reason ? { reason: snap.reason } : {}),
            startedAt: snap.startedAt,
            lastTickAt: snap.lastTickAt,
            lastTick: snap.lastTick,
        };

        res.writeHead(statusCode, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
        });
        if (req.method === "HEAD") {
            res.end();
        } else {
            res.end(JSON.stringify(payload));
        }
    });

    await new Promise<void>((resolveListen, rejectListen) => {
        const onError = (err: Error) => {
            server.off("listening", onListening);
            rejectListen(err);
        };
        const onListening = () => {
            server.off("error", onError);
            resolveListen();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, host);
    });

    const addr = server.address();
    const actualPort = typeof addr === "object" && addr !== null ? addr.port : port;
    const url = `http://${host}:${actualPort}/healthz`;
    log.info("health server listening", { url });

    return {
        server,
        url,
        port: actualPort,
        close: () =>
            new Promise<void>((resolveClose, rejectClose) => {
                server.close((err) => {
                    if (err) rejectClose(err);
                    else resolveClose();
                });
            }),
    };
}

async function main(): Promise<number> {
    const cfg = loadConfig();
    logger.level = cfg.logLevel;
    const flags = parseFlags(process.argv.slice(2));
    const effectiveDryRun = flags.dryRun || cfg.dryRun;
    // One chain client per contract, all paying fees from the same keeper account.
    const makeChain = (contractId: string) => new StellarChain({ ...cfg, contractId });
    const chain = makeChain(cfg.contractId);
    const health = new HealthTracker();

    // Before anything is signed: the RPC must serve the network we sign for (#157).
    await assertSameNetwork(chain, cfg.networkPassphrase);

    // Fees come out of the keeper's own account; warn before it runs dry (#158).
    const watchBalance = () => checkBalance(chain, chain.publicKey, cfg.minBalanceXlm, cfg.networkPassphrase, logger);
    await watchBalance();
    const balanceTimer = flags.once ? undefined : setInterval(() => void watchBalance(), BALANCE_CHECK_INTERVAL_MS);
    balanceTimer?.unref();
    const alertCfg = alertConfigFromEnv();

    let stopping = false;
    let shutdownTimer: NodeJS.Timeout | undefined;
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.on(signal, () => {
            if (stopping) {
                logger.error("second shutdown signal received; forcing exit", { signal });
                process.exit(1);
            }
            logger.info("shutdown requested", { signal });
            stopping = true;
            health.markStopping();
            logger.info("shutdown grace period started", { seconds: cfg.shutdownGraceSeconds });
            shutdownTimer = setTimeout(() => {
                logger.error("shutdown grace period exceeded; forcing exit", {
                    seconds: cfg.shutdownGraceSeconds,
                });
                process.exit(1);
            }, cfg.shutdownGraceSeconds * 1000);
        });
    }

    const contracts = await openContracts(cfg.contractIds, flags.statePath, cfg.perContractState, makeChain, logger);
    if (cfg.outcomeLogPath) {
        // Like the state file, each contract gets its own outcome log when CONTRACT_IDS is used.
        for (const c of contracts) {
            const outcomeLogPath = statePathFor(cfg.outcomeLogPath, c.contractId, cfg.perContractState);
            c.outcomeLog = createOutcomeLogger({ ...cfg, outcomeLogPath });
        }
    }
    // Subscription ids are per contract, so each contract tracks its own failure streaks.
    const alerters: FailureAlerter[] = [];
    if (alertCfg) {
        for (const c of contracts) {
            const alerter = new FailureAlerter(alertCfg, chain.publicKey, c.log);
            alerters.push(alerter);
            c.onOutcome = alerter.record;
        }
    }
    for (const c of contracts) {
        c.log.info("keeper configuration", {
            ...createStartupSummary({ ...cfg, contractId: c.contractId, dryRun: effectiveDryRun }, c.statePath),
        });
    }
    const healthServer =
        !flags.once && cfg.healthPort > 0
            ? await startHealthServer(cfg.healthHost, cfg.healthPort, () => health.snapshot(), logger)
            : null;

    for (const c of contracts) {
        c.log.info("keeper started", {
            ...buildInfoFields(buildInfo()),
            keeper: chain.publicKey,
            dryRun: effectiveDryRun,
            once: flags.once,
            cursor: c.state.cursor,
            candidates: c.state.candidates.length,
            statePath: c.statePath,
            healthUrl: healthServer?.url ?? null,
            // Only the webhook's host is logged, never the full URL.
            ...(alertCfg ? { failureAlerts: { host: alertCfg.url.host, threshold: alertCfg.threshold } } : {}),
        });
    }

    let lastResult: TickResult | null = null;
    let lastError: string | undefined;
    try {
        if (flags.reconcile) {
            await reconcileAll(contracts);
        }

        while (!stopping) {
            // Each contract's tick and save are isolated: one failing doesn't stop the others.
            const pass = summarizePass(
                await runPass(
                    contracts,
                    { ...cfg, dryRun: effectiveDryRun },
                    {
                        forceBackfill: flags.forceBackfill,
                        shouldStop: () => stopping,
                        failureThreshold: cfg.failureThreshold,
                        backoffCapTicks: backoffCapTicks(cfg.pollIntervalMs),
                    },
                ),
            );
            lastResult = pass.result;
            lastError = pass.error;
            if (pass.result !== null && pass.error === undefined) {
                health.recordTickSuccess(pass.result);
            } else {
                health.recordTickFailure(new Error(pass.error));
            }
            // Liveness for the container HEALTHCHECK: the loop is still turning.
            await touchHeartbeat(heartbeatPath()).catch((err) =>
                logger.warn("heartbeat write failed", { error: errorMessage(err) }),
            );
            if (flags.once || stopping) {
                break;
            }
            // Jittered so keepers started together drift apart (#162).
            await sleep(jitteredDelay(cfg.pollIntervalMs, cfg.pollJitterPercent));
        }

        if (shutdownTimer !== undefined) {
            clearTimeout(shutdownTimer);
        }
        for (const c of contracts) {
            await saveState(c.statePath, c.state).catch(() => undefined);
            c.log.info("keeper stopped", { cursor: c.state.cursor });
        }
        await Promise.all(alerters.map((alerter) => alerter.flush()));
    } finally {
        if (balanceTimer) clearInterval(balanceTimer);
        await healthServer?.close();
    }
    if (contracts.length < cfg.contractIds.length) {
        lastError ??= "one or more contracts were skipped: cannot load their state";
    }
    // Last, after every log line, so `tail -n 1` is the summary (#160).
    if (flags.once && flags.jsonSummary) {
        process.stdout.write(`${formatSummary(lastResult, lastError)}\n`);
    }
    // Only --once reports the pass's outcome (#159); a long-running keeper that
    // was asked to stop has done what it should.
    return flags.once ? exitCodeFor(lastError === undefined ? lastResult : null) : 0;
}

function isMainModule(): boolean {
    if (!process.argv[1]) return false;
    try {
        return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
    }
}

if (isMainModule()) {
    main().then(
        (code) => process.exit(code),
        (err) => {
            logger.error("fatal", { error: errorMessage(err) });
            if (err instanceof NetworkMismatchError) process.exit(err.exitCode);
            process.exit(err instanceof ConfigError ? EXIT_CONFIG_ERROR : 1);
        },
    );
}
