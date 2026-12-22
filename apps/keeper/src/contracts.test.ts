// Several contract ids in one process (#173).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";

import type { KeeperChain } from "./chain.js";
import { loadConfig } from "./config.js";
import { contractIdsFromEnv, openContracts, reconcileAll, runPass, statePathFor } from "./contracts.js";
import type { Logger } from "./logger.js";
import { emptyState } from "./state.js";

const A = "CCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCW";
const B = "CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4";
const C = "CC35ZGUDYXYVX3JLP4WK5SS4WTTY45ZLI6V53YY7DFOTJACCK5BTN56D";
const SECRET = "SDKEBXICVF3MUF33QL4HLO5CATI2F2PLX3ZOCFMISD5HUOMVTFP2SPU6";

function env(over: Record<string, string | undefined>): NodeJS.ProcessEnv {
    return {
        STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
        NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
        KEEPER_SECRET: SECRET,
        ...over,
    };
}

type Line = { level: string; msg: string; fields: Record<string, unknown> };
function recorder(): Logger & { lines: Line[] } {
    const lines: Line[] = [];
    const at =
        (level: string) =>
        (msg: string, fields: Record<string, unknown> = {}) =>
            void lines.push({ level, msg, fields });
    return { lines, debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}

/** Chain that serves one due subscription, or fails every call. */
function fakeChain(opts: { fail?: boolean } = {}): KeeperChain & { charged: bigint[] } {
    const charged: bigint[] = [];
    const maybeFail = () => {
        if (opts.fail) throw new Error("RPC unavailable");
    };
    return {
        charged,
        latestLedger: async () => (maybeFail(), 10),
        getEvents: async () => ({ events: [], latestLedger: 10 }),
        isDue: async () => true,
        charge: async (id) => {
            charged.push(id);
            return `tx-${id}`;
        },
    };
}

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "keeper-contracts-"));
    try {
        await run(dir);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

describe("CONTRACT_IDS configuration", () => {
    it("CONTRACT_ID keeps working, with one shared state file", () => {
        const cfg = loadConfig(env({ CONTRACT_ID: A }));
        assert.equal(cfg.contractId, A);
        assert.deepEqual(cfg.contractIds, [A]);
        assert.equal(cfg.perContractState, false);
    });

    it("accepts a comma-separated CONTRACT_IDS, trimming blanks", () => {
        const cfg = loadConfig(env({ CONTRACT_IDS: ` ${A}, ${B} ,,${C}` }));
        assert.deepEqual(cfg.contractIds, [A, B, C]);
        assert.equal(cfg.contractId, A);
        assert.equal(cfg.perContractState, true);
    });

    it("rejects an invalid entry, a duplicate, an empty list, both variables, and neither", () => {
        assert.throws(
            () => contractIdsFromEnv({ CONTRACT_IDS: `${A},not-a-contract` }),
            /not-a-contract is not a valid CONTRACT_IDS entry/,
        );
        assert.throws(() => contractIdsFromEnv({ CONTRACT_IDS: `${A},${A}` }), /lists C\w+ more than once/);
        assert.throws(() => contractIdsFromEnv({ CONTRACT_IDS: " , " }), /lists no contract ids/);
        assert.throws(
            () => contractIdsFromEnv({ CONTRACT_IDS: A, CONTRACT_ID: B }),
            /either CONTRACT_ID or CONTRACT_IDS, not both/,
        );
        assert.throws(() => contractIdsFromEnv({}), /Missing required environment variable CONTRACT_ID/);
    });
});

describe("statePathFor", () => {
    it("keeps the configured path for CONTRACT_ID", () => {
        assert.equal(statePathFor(join("data", "state.json"), A, false), join("data", "state.json"));
    });

    it("derives one file per contract from its id for CONTRACT_IDS", () => {
        assert.equal(
            statePathFor(join("data", ".keeper-state.json"), A, true),
            join("data", `.keeper-state.${A}.json`),
        );
        assert.equal(statePathFor(join("data", "state"), B, true), join("data", `state.${B}.json`));
        assert.notEqual(statePathFor("s.json", A, true), statePathFor("s.json", B, true));
    });
});

describe("one keeper process, several contracts", () => {
    it("each contract loads and saves its own state file", async () => {
        await withTempDir(async (dir) => {
            const base = join(dir, "keeper-state.json");
            await writeFile(
                statePathFor(base, A, true),
                JSON.stringify({ cursor: 5, lastEventId: null, candidates: ["1"] }),
            );
            const log = recorder();
            const runners = await openContracts([A, B], base, true, () => fakeChain(), log);
            assert.deepEqual(
                runners.map((r) => r.state.cursor),
                [5, -1],
                "A resumes its cursor, B starts fresh",
            );

            await runPass(runners, { maxChargesPerTick: 5, dryRun: false }, { gapWindow: 1_000 });

            for (const id of [A, B]) {
                const saved = JSON.parse(await readFile(statePathFor(base, id, true), "utf8"));
                assert.equal(saved.cursor, 10, `${id} saved its own cursor`);
            }
        });
    });

    it("a failing contract does not stop the others, and every log line names its contract", async () => {
        const chains: Record<string, ReturnType<typeof fakeChain>> = {
            [A]: fakeChain(),
            [B]: fakeChain({ fail: true }),
            [C]: fakeChain(),
        };
        const log = recorder();
        const runners = await openContracts([A, B, C], "unused.json", true, (id) => chains[id]!, log, {
            load: async () => ({ ...emptyState(), cursor: 1, lastEventId: null, candidates: ["9"] }),
        });
        const saved: string[] = [];

        const results = await runPass(
            runners,
            { maxChargesPerTick: 5, dryRun: false },
            { gapWindow: 1_000 },
            {
                save: async (path) => void saved.push(path),
            },
        );

        assert.deepEqual(
            results.map((r) => [r.contractId, r.ok]),
            [
                [A, true],
                [B, false],
                [C, true],
            ],
        );
        assert.deepEqual(chains[A]!.charged, [9n]);
        assert.deepEqual(chains[C]!.charged, [9n], "the contract after the failing one still ran");
        assert.deepEqual(saved, [statePathFor("unused.json", A, true), statePathFor("unused.json", C, true)]);
        const failed = log.lines.find((l) => l.msg === "tick failed")!;
        assert.deepEqual(failed.fields, { contract: B, error: "RPC unavailable" });
        assert.ok(
            log.lines.every((l) => l.fields["contract"]),
            "every line is tagged with its contract",
        );
    });

    it("a contract whose state file cannot be loaded is skipped, the rest run", async () => {
        const log = recorder();
        const runners = await openContracts([A, B], "s.json", true, () => fakeChain(), log, {
            load: async (path) => {
                if (path.includes(A)) throw new Error("Invalid keeper state file");
                return { ...emptyState(), cursor: -1, lastEventId: null, candidates: [] };
            },
        });
        assert.deepEqual(
            runners.map((r) => r.contractId),
            [B],
        );
        assert.equal(log.lines[0]!.msg, "contract skipped: cannot load its state");
        assert.equal(log.lines[0]!.fields["contract"], A);
    });

    it("still fails fast when no contract can be loaded (single CONTRACT_ID behaves as before)", async () => {
        await assert.rejects(
            openContracts([A], "s.json", false, () => fakeChain(), recorder(), {
                load: async () => {
                    throw new Error("Invalid keeper state file s.json");
                },
            }),
            /Invalid keeper state file s\.json/,
        );
    });

    it("--reconcile failing for one contract does not stop the others", async () => {
        const withCount = (count: bigint | null) =>
            Object.assign(fakeChain(), {
                subscriptionCount: async () => {
                    if (count === null) throw new Error("simulation failed");
                    return count;
                },
            });
        const chains: Record<string, ReturnType<typeof withCount>> = { [A]: withCount(null), [B]: withCount(2n) };
        const log = recorder();
        const runners = await openContracts([A, B], "s.json", true, (id) => chains[id]!, log, {
            load: async () => ({ ...emptyState(), cursor: 1, lastEventId: null, candidates: [] }),
        });
        await reconcileAll(runners, { save: async () => undefined });
        assert.deepEqual(
            runners.map((r) => r.state.candidates),
            [[], ["1", "2"]],
        );
        assert.ok(log.lines.some((l) => l.msg === "reconcile failed" && l.fields["contract"] === A));
    });
});
