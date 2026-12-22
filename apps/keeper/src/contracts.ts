/**
 * Several contract ids in one keeper process (#173).
 *
 * `CONTRACT_IDS` (comma separated) lists the contracts; `CONTRACT_ID` keeps
 * working for a single one. Each contract gets its own chain client, its own
 * state file and its own error handling, so one contract failing (a corrupt
 * state file, a reverted read, an RPC error) never stops the others.
 */
import { StrKey } from "@stellar/stellar-sdk";
import { basename, dirname, extname, join } from "node:path";

import type { KeeperChain } from "./chain.js";
import { reconcile, tick, type TickConfig, type TickOptions, type TickResult } from "./keeper.js";
import type { Logger } from "./logger.js";
import type { OutcomeLogger } from "./outcomes.js";
import { loadState, saveState, type KeeperState } from "./state.js";
import { errorMessage } from "./util.js";

function validContractId(id: string, variable: string): string {
    if (!StrKey.isValidContract(id)) {
        throw new Error(`${id} is not a valid ${variable} entry (expected a C... contract address)`);
    }
    return id;
}

/**
 * Contract ids from the environment: `CONTRACT_IDS` (comma separated, blanks
 * ignored, duplicates rejected) or, when that is unset, `CONTRACT_ID`.
 * Setting both is an error, so a stale `CONTRACT_ID` can't silently be ignored.
 */
export function contractIdsFromEnv(env: NodeJS.ProcessEnv): string[] {
    const list = env["CONTRACT_IDS"]?.trim();
    const single = env["CONTRACT_ID"]?.trim();
    if (list && single) {
        throw new Error("Set either CONTRACT_ID or CONTRACT_IDS, not both");
    }
    if (!list) {
        if (!single) {
            throw new Error(
                "Missing required environment variable CONTRACT_ID (or CONTRACT_IDS for several contracts)",
            );
        }
        if (!StrKey.isValidContract(single)) {
            throw new Error(`${single} is not a valid CONTRACT_ID (expected a C... contract address)`);
        }
        return [single];
    }
    const ids = list
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id !== "")
        .map((id) => validContractId(id, "CONTRACT_IDS"));
    if (ids.length === 0) {
        throw new Error("CONTRACT_IDS is set but lists no contract ids");
    }
    const seen = new Set<string>();
    for (const id of ids) {
        if (seen.has(id)) throw new Error(`CONTRACT_IDS lists ${id} more than once`);
        seen.add(id);
    }
    return ids;
}

/**
 * State file for one contract. With `CONTRACT_ID` the configured path is used
 * as-is, so existing deployments keep their cursor. With `CONTRACT_IDS` each
 * contract gets `<dir>/<name>.<contract id><ext>` next to the configured path,
 * e.g. `.keeper-state.json` → `.keeper-state.CDQL…PEH4.json`.
 */
export function statePathFor(baseStatePath: string, contractId: string, perContract: boolean): string {
    if (!perContract) return baseStatePath;
    const ext = extname(baseStatePath) || ".json";
    const stem = basename(baseStatePath, extname(baseStatePath));
    return join(dirname(baseStatePath), `${stem}.${contractId}${ext}`);
}

/** Adds `fields` (e.g. the contract id) to every line a logger writes. */
export function withFields(log: Logger, fields: Record<string, unknown>): Logger {
    return {
        debug: (msg, extra) => log.debug(msg, { ...fields, ...extra }),
        info: (msg, extra) => log.info(msg, { ...fields, ...extra }),
        warn: (msg, extra) => log.warn(msg, { ...fields, ...extra }),
        error: (msg, extra) => log.error(msg, { ...fields, ...extra }),
        ...(log.metric
            ? { metric: (name: string, extra?: Record<string, unknown>) => log.metric!(name, { ...fields, ...extra }) }
            : {}),
    };
}

/** One contract the keeper serves, with everything a pass needs. */
export interface ContractRunner {
    contractId: string;
    statePath: string;
    chain: KeeperChain;
    state: KeeperState;
    /** Optional log of failed checks and charges (OUTCOME_LOG_PATH). */
    outcomeLog?: OutcomeLogger;
    /** Per-subscription outcome hook, e.g. this contract's failure alerts. */
    onOutcome?: TickOptions["onOutcome"];
    /** Logger that tags every line with `contract`. */
    log: Logger;
}

export interface OpenContractsDeps {
    load?: (path: string) => Promise<KeeperState>;
}

/**
 * Loads each contract's state and builds its chain client. A contract whose
 * state cannot be loaded is logged and left out; the others still run. If
 * none can be loaded, the first error is thrown (nothing would run).
 */
export async function openContracts(
    contractIds: string[],
    baseStatePath: string,
    perContract: boolean,
    makeChain: (contractId: string) => KeeperChain,
    log: Logger,
    deps: OpenContractsDeps = {},
): Promise<ContractRunner[]> {
    const load = deps.load ?? loadState;
    const runners: ContractRunner[] = [];
    let firstError: unknown;
    for (const contractId of contractIds) {
        const statePath = statePathFor(baseStatePath, contractId, perContract);
        const contractLog = withFields(log, { contract: contractId });
        try {
            const state = await load(statePath);
            runners.push({ contractId, statePath, chain: makeChain(contractId), state, log: contractLog });
        } catch (err) {
            firstError ??= err;
            contractLog.error("contract skipped: cannot load its state", { statePath, error: errorMessage(err) });
        }
    }
    if (runners.length === 0) {
        throw firstError instanceof Error ? firstError : new Error(errorMessage(firstError));
    }
    return runners;
}

export interface PassDeps {
    tick?: typeof tick;
    save?: (path: string, state: KeeperState) => Promise<void>;
}

/** Outcome of one pass for one contract. */
export type ContractPassResult =
    { contractId: string; ok: true; result: TickResult } | { contractId: string; ok: false; error: string };

/**
 * One keeper pass over every contract, in order. Each contract's tick and
 * state save are isolated: an error is logged with the contract id and the
 * pass moves on to the next contract.
 */
export async function runPass(
    runners: ContractRunner[],
    cfg: TickConfig,
    opts: TickOptions,
    deps: PassDeps = {},
): Promise<ContractPassResult[]> {
    const runTick = deps.tick ?? tick;
    const save = deps.save ?? saveState;
    const results: ContractPassResult[] = [];
    for (const runner of runners) {
        try {
            const result = await runTick(
                runner.chain,
                runner.state,
                cfg,
                runner.log,
                {
                    ...opts,
                    ...(runner.onOutcome ? { onOutcome: runner.onOutcome } : {}),
                },
                runner.outcomeLog,
            );
            await save(runner.statePath, runner.state);
            runner.log.info("tick complete", { ...result });
            results.push({ contractId: runner.contractId, ok: true, result });
        } catch (err) {
            const error = errorMessage(err);
            runner.log.error("tick failed", { error });
            results.push({ contractId: runner.contractId, ok: false, error });
        }
    }
    return results;
}

/**
 * One result for the whole pass: counters are summed over the contracts that
 * ran and `cursor` is the furthest-behind one. `error` is set when any
 * contract failed; `result` is null when all of them did.
 */
export function summarizePass(results: ContractPassResult[]): { result: TickResult | null; error?: string } {
    let result: TickResult | null = null;
    const errors: string[] = [];
    for (const r of results) {
        if (!r.ok) {
            errors.push(results.length === 1 ? r.error : `${r.contractId}: ${r.error}`);
        } else if (result === null) {
            result = { ...r.result };
        } else {
            result = {
                checked: result.checked + r.result.checked,
                due: result.due + r.result.due,
                charged: result.charged + r.result.charged,
                failed: result.failed + r.result.failed,
                skipped: result.skipped + r.result.skipped,
                events: result.events + r.result.events,
                cursor: Math.min(result.cursor, r.result.cursor),
            };
        }
    }
    return errors.length > 0 ? { result, error: errors.join("; ") } : { result };
}

/** `--reconcile` for every contract; a failure in one is logged and skipped. */
export async function reconcileAll(runners: ContractRunner[], deps: PassDeps = {}): Promise<void> {
    const save = deps.save ?? saveState;
    for (const runner of runners) {
        try {
            await reconcile(
                runner.chain as KeeperChain & { subscriptionCount(): Promise<bigint> },
                runner.state,
                runner.log,
            );
            await save(runner.statePath, runner.state);
        } catch (err) {
            runner.log.error("reconcile failed", { error: errorMessage(err) });
        }
    }
}
