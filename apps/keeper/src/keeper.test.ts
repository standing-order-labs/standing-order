import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";

import { HealthTracker, startHealthServer } from "./index.js";
import {
    PermanentRpcError,
    TransientRpcError,
    isTransientRpcError,
    type EventPage,
    type KeeperChain,
    type KeeperEvent,
} from "./chain.js";
import type { Logger } from "./logger.js";
import { createOutcomeLogger, verifyOutcomeLog } from "./outcomes.js";
import { backoffDelayMs, reconcile, tick, type TickResult } from "./keeper.js";
import { applyEvent, emptyState, loadState, saveState, type KeeperState } from "./state.js";

const silent: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeFakeSleep(): { sleep: (ms: number) => Promise<void>; delays: number[] } {
    const delays: number[] = [];
    return {
        delays,
        sleep: async (ms: number) => {
            delays.push(ms);
        },
    };
}

const KEEPER_SECRET = "SDKEBXICVF3MUF33QL4HLO5CATI2F2PLX3ZOCFMISD5HUOMVTFP2SPU6";

function mkCfg(over: { maxChargesPerTick?: number; dryRun?: boolean } = {}) {
    return {
        maxChargesPerTick: over.maxChargesPerTick ?? 100,
        dryRun: over.dryRun ?? false,
    };
}

/** Fake chain: scripted events per ledger, scripted due set, records charges. */
class FakeChain implements KeeperChain {
    latest = 0;
    events: KeeperEvent[] = [];
    due = new Set<string>();
    failIsDue = new Set<string>();
    failCharge = new Set<string>();
    failChargeWithNotDue = new Set<string>();
    isDueCalls: string[] = [];
    chargeCalls: string[] = [];
    charged: string[] = [];

    async latestLedger(): Promise<number> {
        return this.latest;
    }
    async getEvents(fromLedger: number, toLedger: number): Promise<EventPage> {
        const seen = new Set<string>();
        const events = this.events.filter((e) => {
            if (e.ledger < fromLedger || e.ledger > toLedger || seen.has(e.id)) {
                return false;
            }
            seen.add(e.id);
            return true;
        });
        return { events, latestLedger: this.latest };
    }
    async isDue(subId: bigint): Promise<boolean> {
        const id = subId.toString();
        this.isDueCalls.push(id);
        if (this.failIsDue.has(id)) {
            throw new Error(`isDue failed for ${id}`);
        }
        return this.due.has(id);
    }
    async charge(subId: bigint): Promise<string> {
        const id = subId.toString();
        this.chargeCalls.push(id);
        if (this.failChargeWithNotDue.has(id)) {
            // Shape of the thrown error when the contract reverts with
            // `Error::NotDue` (code 7), as surfaced by `prepareTransaction`'s
            // simulation failure.
            throw new Error(
                `Transaction simulation failed: "HostError: Error(Contract, #7)\n\nEvent log (newest first):\n   0: [Diagnostic Event] ..."`,
            );
        }
        if (this.failCharge.has(id)) {
            throw new Error(`charge failed for ${id}`);
        }
        this.charged.push(id);
        return `tx-${id}`;
    }
}

function ev(id: string, ledger: number, name: KeeperEvent["name"], subId?: bigint, planId?: bigint): KeeperEvent {
    return { id, ledger, name, subId, planId, topics: [name] };
}

describe("keeper event ingestion", () => {
    it("adds candidates from subscribed events and charges them", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.events = [ev("a", 90, "subscribed", 1n, 1n), ev("b", 95, "subscribed", 2n, 1n)];
        chain.due.add("1");
        chain.due.add("2");
        const state: KeeperState = emptyState();

        const res = await tick(chain, state, mkCfg(), silent);
        assert.equal(res.events, 2);
        assert.deepEqual(chain.charged.sort(), ["1", "2"]);
        assert.deepEqual(state.candidates.sort(), ["1", "2"]);
        assert.equal(state.cursor, 100);
    });

    it("ignores duplicate events (same id)", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.events = [ev("a", 90, "subscribed", 1n, 1n), ev("a", 90, "subscribed", 1n, 1n)];
        const state: KeeperState = emptyState();
        const res = await tick(chain, state, mkCfg(), silent);
        assert.equal(res.events, 1);
        assert.deepEqual(state.candidates, ["1"]);
    });

    it("removes candidates on cancel", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.events = [
            ev("a", 90, "subscribed", 1n, 1n),
            ev("b", 91, "subscribed", 2n, 1n),
            ev("c", 92, "cancelled", 1n),
        ];
        chain.due.add("1");
        chain.due.add("2");
        const state: KeeperState = emptyState();

        await tick(chain, state, mkCfg(), silent);
        assert.deepEqual(state.candidates, ["2"]);
        assert.deepEqual(chain.charged, ["2"]);
    });
});

describe("keeper tick charging", () => {
    it("checks every candidate and charges only the due subscriptions", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due.add("1");
        chain.due.add("3");
        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2", "3"],
        };

        const result = await tick(chain, state, mkCfg(), silent);

        assert.deepEqual(result, {
            checked: 3,
            due: 2,
            charged: 2,
            failed: 0,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(chain.isDueCalls, ["1", "2", "3"]);
        assert.deepEqual(chain.chargeCalls, ["1", "3"]);
        assert.deepEqual(chain.charged, ["1", "3"]);
    });

    it("does not charge due subscriptions in dry-run mode", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due.add("1");
        chain.due.add("2");
        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2"],
        };

        const result = await tick(chain, state, mkCfg({ dryRun: true }), silent);

        assert.deepEqual(result, {
            checked: 2,
            due: 2,
            charged: 0,
            failed: 0,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(chain.isDueCalls, ["1", "2"]);
        assert.deepEqual(chain.chargeCalls, []);
        assert.deepEqual(chain.charged, []);
    });

    it("stops after the configured number of successful charges", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due = new Set(["1", "2", "3", "4"]);
        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2", "3", "4"],
        };

        const result = await tick(chain, state, mkCfg({ maxChargesPerTick: 2 }), silent);

        assert.deepEqual(result, {
            checked: 2,
            due: 2,
            charged: 2,
            failed: 0,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(chain.isDueCalls, ["1", "2"]);
        assert.deepEqual(chain.chargeCalls, ["1", "2"]);
        assert.deepEqual(chain.charged, ["1", "2"]);
    });

    it("continues after isDue and charge failures", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due = new Set(["1", "2", "3", "4", "5"]);
        chain.failIsDue.add("2");
        chain.failCharge.add("3");
        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2", "3", "4", "5"],
        };

        const result = await tick(chain, state, mkCfg(), silent);

        assert.deepEqual(result, {
            checked: 5,
            due: 4,
            charged: 3,
            failed: 2,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(chain.isDueCalls, ["1", "2", "3", "4", "5"]);
        assert.deepEqual(chain.chargeCalls, ["1", "3", "4", "5"]);
        assert.deepEqual(chain.charged, ["1", "4", "5"]);
    });

    it("does not count a NotDue charge revert as a failure", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due = new Set(["1", "2"]);
        // Simulates another keeper having already charged subscription "1"
        // between this keeper's `isDue` check and its `charge` call.
        chain.failChargeWithNotDue.add("1");
        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2"],
        };

        const result = await tick(chain, state, mkCfg(), silent);

        assert.deepEqual(result, {
            checked: 2,
            due: 2,
            charged: 1,
            failed: 0,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(chain.chargeCalls, ["1", "2"]);
        assert.deepEqual(chain.charged, ["2"]);
    });

    it("still counts a non-NotDue charge revert as a failure", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due = new Set(["1"]);
        chain.failCharge.add("1");
        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1"],
        };

        const result = await tick(chain, state, mkCfg(), silent);

        assert.deepEqual(result, {
            checked: 1,
            due: 1,
            charged: 0,
            failed: 1,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(chain.charged, []);
    });

    it("finishes an in-flight charge and does not start another after shutdown", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due = new Set(["1", "2"]);
        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2"],
        };
        let stopping = false;
        chain.charge = async (subId: bigint): Promise<string> => {
            const id = subId.toString();
            chain.chargeCalls.push(id);
            await Promise.resolve();
            chain.charged.push(id);
            stopping = true;
            return `tx-${id}`;
        };

        const result = await tick(chain, state, mkCfg(), silent, {
            shouldStop: () => stopping,
        });

        assert.deepEqual(chain.chargeCalls, ["1"]);
        assert.deepEqual(chain.charged, ["1"]);
        assert.equal(result.charged, 1);
    });
});

describe("keeper cursor persistence & recovery", () => {
    it("persists cursor and candidates across restart", async () => {
        const dir = await mkdtemp(join(tmpdir(), "keeper-test-"));
        const path = join(dir, "state.json");
        try {
            const chain = new FakeChain();
            chain.latest = 100;
            chain.events = [ev("a", 90, "subscribed", 1n, 1n)];
            const state: KeeperState = emptyState();
            await tick(chain, state, mkCfg(), silent);
            await saveState(path, state);

            const reloaded = await loadState(path);
            assert.equal(reloaded.cursor, 100);
            assert.deepEqual(reloaded.candidates, ["1"]);

            // Second run: no new events, no charges.
            chain.charged = [];
            chain.latest = 110;
            const res = await tick(chain, reloaded, mkCfg(), silent);
            assert.equal(res.events, 0);
            assert.deepEqual(chain.charged, []);
            assert.equal(reloaded.cursor, 110);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("recovers after a gap by re-scanning the gap window", async () => {
        const chain = new FakeChain();
        chain.latest = 100_000;
        // Simulate an event that occurred while we were down, within the gap window.
        chain.events = [ev("missed", 99_000, "subscribed", 7n, 1n)];
        chain.due.add("7");
        const state: KeeperState = { ...emptyState(), cursor: 10, lastEventId: null, candidates: [] };

        const res = await tick(chain, state, mkCfg(), silent, { gapWindow: 17_280 });
        assert.equal(res.events, 1);
        assert.deepEqual(state.candidates, ["7"]);
        assert.equal(state.cursor, 100_000);
        assert.deepEqual(chain.charged, ["7"]);
    });

    it("bootstrap scan on missing cursor uses backfill window", async () => {
        const chain = new FakeChain();
        chain.latest = 100_000;
        chain.events = [
            ev("old", 1, "subscribed", 1n, 1n), // outside window
            ev("new", 99_500, "subscribed", 2n, 1n), // inside window
        ];
        const state: KeeperState = emptyState();
        const res = await tick(chain, state, mkCfg(), silent, { backfillWindow: 1_000 });
        assert.equal(res.events, 1);
        assert.deepEqual(state.candidates, ["2"]);
    });
});

describe("state.applyEvent", () => {
    it("is idempotent", () => {
        const s: KeeperState = emptyState();
        const e = { name: "subscribed", subId: 1n, planId: 1n };
        applyEvent(s, e);
        applyEvent(s, e);
        assert.deepEqual(s.candidates, ["1"]);
    });
});

describe("outcome log", () => {
    it("writes one line per failed is_due and per failed charge", async () => {
        const dir = await mkdtemp(join(tmpdir(), "keeper-outcome-"));
        const path = join(dir, "outcomes.log");
        try {
            const chain = new FakeChain();
            chain.latest = 100;
            chain.due = new Set(["1", "2"]);
            chain.failIsDue.add("1");
            chain.failCharge.add("2");
            const state: KeeperState = { ...emptyState(), cursor: 100, lastEventId: null, candidates: ["1", "2"] };
            const outcomeLog = createOutcomeLogger({
                outcomeLogPath: path,
                outcomeLogSign: false,
                keeperSecret: KEEPER_SECRET,
            });

            await tick(chain, state, mkCfg(), silent, {}, outcomeLog);

            const lines = (await readFile(path, "utf8")).trim().split("\n");
            assert.equal(lines.length, 2);
            const entries = lines.map((l) => JSON.parse(l));
            assert.equal(entries[0].subscriptionId, "1");
            assert.equal(entries[0].step, "is_due");
            assert.equal(entries[1].subscriptionId, "2");
            assert.equal(entries[1].step, "charge");
            assert.equal(entries[0].signature, undefined);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("writes nothing when OUTCOME_LOG_PATH is unset", async () => {
        const dir = await mkdtemp(join(tmpdir(), "keeper-outcome-"));
        const path = join(dir, "outcomes.log");
        try {
            const chain = new FakeChain();
            chain.latest = 100;
            chain.due = new Set(["1"]);
            chain.failIsDue.add("1");
            const state: KeeperState = { ...emptyState(), cursor: 100, lastEventId: null, candidates: ["1"] };
            const outcomeLog = createOutcomeLogger({
                outcomeLogPath: undefined,
                outcomeLogSign: false,
                keeperSecret: KEEPER_SECRET,
            });
            assert.equal(outcomeLog, undefined);

            await tick(chain, state, mkCfg(), silent, {}, outcomeLog);

            await assert.rejects(() => readFile(path, "utf8"));
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("signs each line with the keeper's key when OUTCOME_LOG_SIGN is true", async () => {
        const dir = await mkdtemp(join(tmpdir(), "keeper-outcome-"));
        const path = join(dir, "outcomes.log");
        try {
            const chain = new FakeChain();
            chain.latest = 100;
            chain.due = new Set(["1"]);
            chain.failCharge.add("1");
            const state: KeeperState = { ...emptyState(), cursor: 100, lastEventId: null, candidates: ["1"] };
            const outcomeLog = createOutcomeLogger({
                outcomeLogPath: path,
                outcomeLogSign: true,
                keeperSecret: KEEPER_SECRET,
            });

            await tick(chain, state, mkCfg(), silent, {}, outcomeLog);

            const line = (await readFile(path, "utf8")).trim();
            const entry = JSON.parse(line);
            assert.equal(typeof entry.signature, "string");
            assert.equal(typeof entry.publicKey, "string");

            const result = await verifyOutcomeLog(path);
            assert.equal(result.ok, true);
            assert.equal(result.verifiedLines, 1);
            assert.deepEqual(result.failures, []);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("detects a tampered line offline", async () => {
        const dir = await mkdtemp(join(tmpdir(), "keeper-outcome-"));
        const path = join(dir, "outcomes.log");
        try {
            const chain = new FakeChain();
            chain.latest = 100;
            chain.due = new Set(["1"]);
            chain.failCharge.add("1");
            const state: KeeperState = { ...emptyState(), cursor: 100, lastEventId: null, candidates: ["1"] };
            const outcomeLog = createOutcomeLogger({
                outcomeLogPath: path,
                outcomeLogSign: true,
                keeperSecret: KEEPER_SECRET,
            });

            await tick(chain, state, mkCfg(), silent, {}, outcomeLog);

            const original = JSON.parse((await readFile(path, "utf8")).trim());
            const tampered = { ...original, error: "a different error entirely" };
            await rm(path);
            await appendFile(path, JSON.stringify(tampered) + "\n", "utf8");

            const result = await verifyOutcomeLog(path);
            assert.equal(result.ok, false);
            assert.equal(result.failures.length, 1);
            assert.equal(result.verifiedLines, 0);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it("never includes the secret key in a written line", async () => {
        const dir = await mkdtemp(join(tmpdir(), "keeper-outcome-"));
        const path = join(dir, "outcomes.log");
        try {
            const chain = new FakeChain();
            chain.latest = 100;
            chain.due = new Set(["1"]);
            chain.failCharge.add("1");
            const state: KeeperState = { ...emptyState(), cursor: 100, lastEventId: null, candidates: ["1"] };
            const outcomeLog = createOutcomeLogger({
                outcomeLogPath: path,
                outcomeLogSign: true,
                keeperSecret: KEEPER_SECRET,
            });

            await tick(chain, state, mkCfg(), silent, {}, outcomeLog);

            const contents = await readFile(path, "utf8");
            assert.ok(!contents.includes(KEEPER_SECRET));
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});

describe("backing off from failing subscriptions (#163)", () => {
    function setup() {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due.add("1");
        chain.due.add("2");
        chain.failCharge.add("1");
        const state: KeeperState = { ...emptyState(), cursor: 100, candidates: ["1", "2"] };
        return { chain, state };
    }
    const opts = { failureThreshold: 3, backoffCapTicks: 4 };

    it("records consecutive failures in the state and skips after the threshold, growing to the cap", async () => {
        const { chain, state } = setup();
        const attemptsOn1: number[] = [];
        const skippedPerTick: number[] = [];
        for (let t = 1; t <= 24; t++) {
            const before = chain.chargeCalls.filter((id) => id === "1").length;
            const result = await tick(chain, state, mkCfg(), silent, opts);
            attemptsOn1.push(chain.chargeCalls.filter((id) => id === "1").length - before);
            skippedPerTick.push(result.skipped);
        }
        // Ticks at which subscription 1 was attempted: 3 in a row, then gaps of
        // 1, 2, 4 skipped ticks, then the cap (4) from there on.
        const attemptedAt = attemptsOn1.flatMap((n, i) => (n > 0 ? [i + 1] : []));
        assert.deepEqual(attemptedAt, [1, 2, 3, 5, 8, 13, 18, 23]);
        assert.equal(state.failures["1"]?.count, 8);
        assert.ok(
            skippedPerTick.some((n) => n === 1),
            "skips are counted in the tick result",
        );
        // Subscription 2 is unaffected and charged every tick.
        assert.equal(chain.charged.filter((id) => id === "2").length, 24);
        assert.equal(state.failures["2"], undefined);
    });

    it("a success resets the counter", async () => {
        const { chain, state } = setup();
        for (let t = 0; t < 4; t++) await tick(chain, state, mkCfg(), silent, opts);
        assert.equal(state.failures["1"]?.count, 3, "the 4th tick was a backoff skip");
        chain.failCharge.delete("1");
        while (state.failures["1"]) await tick(chain, state, mkCfg(), silent, opts);
        assert.ok(chain.charged.includes("1"));
        assert.equal(state.failures["1"], undefined);
    });

    it("skipped subscriptions are logged at debug", async () => {
        const { chain, state } = setup();
        const debug: string[] = [];
        const log: Logger = { ...silent, debug: (msg) => debug.push(msg) };
        for (let t = 0; t < 4; t++) await tick(chain, state, mkCfg(), log, opts);
        assert.ok(debug.includes("skipping subscription after repeated failures"));
    });

    it("failures survive a restart through the state file", async () => {
        const { chain, state } = setup();
        for (let t = 0; t < 3; t++) await tick(chain, state, mkCfg(), silent, opts);
        const dir = await mkdtemp(join(tmpdir(), "keeper-backoff-"));
        try {
            await saveState(join(dir, "s.json"), state);
            const reloaded = await loadState(join(dir, "s.json"));
            assert.deepEqual(reloaded.failures, state.failures);
            assert.equal(reloaded.tick, 3);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});

describe("pruning finished subscriptions (#164)", () => {
    it("cancel removes the id and everything recorded about it", () => {
        const s = emptyState();
        applyEvent(s, { name: "subscribed", subId: 1n, planId: 9n });
        s.failures["1"] = { count: 2, retryAtTick: 0 };
        applyEvent(s, { name: "cancelled", subId: 1n });
        assert.deepEqual([s.candidates, s.plans, s.failures], [[], {}, {}]);
    });

    it("plan deactivation removes that plan's subscriptions only", () => {
        const s = emptyState();
        applyEvent(s, { name: "subscribed", subId: 1n, planId: 9n });
        applyEvent(s, { name: "subscribed", subId: 2n, planId: 9n });
        applyEvent(s, { name: "subscribed", subId: 3n, planId: 4n });
        applyEvent(s, { name: "plan_deactivated", planId: 9n });
        assert.deepEqual(s.candidates, ["3"]);
        assert.deepEqual(s.plans, { "3": "4" });
    });

    it("no pruning while subscriptions are live (and charged events change nothing)", () => {
        const s = emptyState();
        applyEvent(s, { name: "subscribed", subId: 1n, planId: 9n });
        applyEvent(s, { name: "charged", subId: 1n });
        applyEvent(s, { name: "plan_deactivated", planId: 5n });
        assert.deepEqual(s.candidates, ["1"]);
        assert.deepEqual(s.plans, { "1": "9" });
    });

    it("a resubscribe (new id) is unaffected by the old id's cancel", () => {
        const s = emptyState();
        applyEvent(s, { name: "subscribed", subId: 1n, planId: 9n });
        applyEvent(s, { name: "cancelled", subId: 1n });
        applyEvent(s, { name: "subscribed", subId: 2n, planId: 9n });
        assert.deepEqual(s.candidates, ["2"]);
        assert.deepEqual(s.plans, { "2": "9" });
    });

    it("the state file stays bounded with 1,000 cancelled subscriptions", async () => {
        const chain = new FakeChain();
        // 1,000 subscriptions across ledgers 10-29, each cancelled later (40-59).
        for (let i = 1n; i <= 1000n; i++) {
            const offset = Number((i - 1n) / 50n);
            chain.events.push(ev(`s${i}`, 10 + offset, "subscribed", i, 1n + (i % 5n)));
            chain.events.push(ev(`c${i}`, 40 + offset, "cancelled", i));
        }
        chain.latest = 60;
        const state = emptyState();
        await tick(chain, state, mkCfg(), silent, { backfillWindow: 1_000 });
        const dir = await mkdtemp(join(tmpdir(), "keeper-prune-"));
        try {
            await saveState(join(dir, "s.json"), state);
            const size = (await readFile(join(dir, "s.json"), "utf8")).length;
            assert.deepEqual(state.candidates, []);
            assert.deepEqual(state.plans, {});
            assert.ok(size < 300, `state file is ${size} bytes`);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});

describe("debug logging of is_due (#161)", () => {
    it("logs each is_due result at debug", async () => {
        const chain = new FakeChain();
        chain.latest = 100;
        chain.due.add("2");
        const state: KeeperState = { ...emptyState(), cursor: 100, lastEventId: null, candidates: ["1", "2"] };
        const debug: Record<string, unknown>[] = [];
        const log: Logger = { ...silent, debug: (msg, fields) => msg === "is_due result" && debug.push(fields ?? {}) };
        await tick(chain, state, mkCfg({ dryRun: true }), log);
        assert.deepEqual(
            debug.map((f) => [String(f["subId"]), f["due"]]),
            [
                ["1", false],
                ["2", true],
            ],
        );
    });
});

describe("structured tick metrics", () => {
    it("emits checked, due, charged, failed, events, cursor, and durationMs matching TickResult", async () => {
        const chain = new FakeChain();
        chain.latest = 120;
        chain.events = [ev("e1", 115, "subscribed", 4n, 1n)];
        chain.due = new Set(["1", "2", "3", "4"]);
        chain.failIsDue.add("2");
        chain.failCharge.add("3");
        const state: KeeperState = {
            ...emptyState(),
            cursor: 110,
            lastEventId: null,
            candidates: ["1", "2", "3"],
        };

        const emitted: Array<{ name: string; fields?: Record<string, unknown> }> = [];
        const metricLogger: Logger = {
            debug: () => {},
            info: () => {},
            warn: () => {},
            error: () => {},
            metric: (name, fields) => {
                emitted.push({ name, fields });
            },
        };

        const result = await tick(chain, state, mkCfg(), metricLogger);

        assert.equal(emitted.length, 1);
        assert.equal(emitted[0]!.name, "keeper.tick");
        const fields = emitted[0]!.fields!;
        assert.equal(fields.checked, result.checked);
        assert.equal(fields.due, result.due);
        assert.equal(fields.charged, result.charged);
        assert.equal(fields.failed, result.failed);
        assert.equal(fields.events, result.events);
        assert.equal(fields.cursor, result.cursor);
        assert.equal(typeof fields.durationMs, "number");
        assert.ok((fields.durationMs as number) >= 0);
        assert.deepEqual(
            {
                checked: fields.checked,
                due: fields.due,
                charged: fields.charged,
                failed: fields.failed,
            },
            { checked: 4, due: 3, charged: 2, failed: 2 },
        );
    });
});

describe("GET /healthz endpoint", () => {
    it("returns 200 while healthy, 503 when a tick fails or stopping, and never exposes secrets", async () => {
        const tracker = new HealthTracker();
        const healthServer = await startHealthServer("127.0.0.1", 0, () => tracker.snapshot(), silent);

        try {
            const initialRes = await fetch(healthServer.url);
            assert.equal(initialRes.status, 200);
            const initialBody = (await initialRes.json()) as Record<string, unknown>;
            assert.equal(initialBody.status, "ok");
            assert.equal(initialBody.lastTickAt, null);
            assert.equal(initialBody.lastTick, null);

            const tickResult: TickResult = {
                checked: 5,
                due: 3,
                charged: 2,
                failed: 1,
                skipped: 0,
                events: 2,
                cursor: 450,
            };
            tracker.recordTickSuccess(tickResult);

            const healthyRes = await fetch(healthServer.url);
            assert.equal(healthyRes.status, 200);
            const healthyBody = (await healthyRes.json()) as Record<string, unknown>;
            assert.deepEqual(Object.keys(healthyBody).sort(), ["lastTick", "lastTickAt", "startedAt", "status"]);
            assert.equal(healthyBody.status, "ok");
            assert.equal(typeof healthyBody.lastTickAt, "string");
            assert.deepEqual(healthyBody.lastTick, tickResult);

            const headRes = await fetch(healthServer.url, { method: "HEAD" });
            assert.equal(headRes.status, 200);
            assert.equal(await headRes.text(), "");

            tracker.recordTickFailure(new Error("rpc connection refused"));
            const unhealthyRes = await fetch(healthServer.url);
            assert.equal(unhealthyRes.status, 503);
            const unhealthyBody = (await unhealthyRes.json()) as Record<string, unknown>;
            assert.equal(unhealthyBody.status, "unhealthy");
            assert.equal(unhealthyBody.reason, "rpc connection refused");

            tracker.recordTickSuccess(tickResult);
            const recoveredRes = await fetch(healthServer.url);
            assert.equal(recoveredRes.status, 200);

            tracker.markStopping();
            const stoppingRes = await fetch(healthServer.url);
            assert.equal(stoppingRes.status, 503);
            const stoppingBody = (await stoppingRes.json()) as Record<string, unknown>;
            assert.equal(stoppingBody.status, "unhealthy");
            assert.equal(stoppingBody.reason, "shutting down");

            const notFoundRes = await fetch(`http://127.0.0.1:${healthServer.port}/unknown`);
            assert.equal(notFoundRes.status, 404);

            const methodRes = await fetch(healthServer.url, { method: "POST" });
            assert.equal(methodRes.status, 405);
        } finally {
            await healthServer.close();
        }
    });
});

describe("backoffDelayMs", () => {
    it("grows exponentially and caps at maxDelayMs", () => {
        assert.equal(backoffDelayMs(0, 100, 250), 100);
        assert.equal(backoffDelayMs(1, 100, 250), 200);
        assert.equal(backoffDelayMs(2, 100, 250), 250);
        assert.equal(backoffDelayMs(3, 100, 250), 250);
    });
});

describe("isTransientRpcError", () => {
    it("classifies transient RPC, HTTP, JSON-RPC, and network errors as retryable", () => {
        assert.equal(isTransientRpcError(new TransientRpcError("temporary")), true);
        assert.equal(isTransientRpcError({ status: 408 }), true);
        assert.equal(isTransientRpcError({ status: 429 }), true);
        assert.equal(isTransientRpcError({ status: 502 }), true);
        assert.equal(isTransientRpcError({ response: { status: 503 } }), true);
        assert.equal(isTransientRpcError({ code: -32603, message: "Internal error" }), true);
        assert.equal(isTransientRpcError({ code: -32000, message: "Server overloaded" }), true);
        assert.equal(isTransientRpcError(Object.assign(new Error("reset"), { code: "ECONNRESET" })), true);
        assert.equal(
            isTransientRpcError(
                new TypeError("fetch failed", {
                    cause: Object.assign(new Error("connect timeout"), { code: "UND_ERR_CONNECT_TIMEOUT" }),
                }),
            ),
            true,
        );
        assert.equal(isTransientRpcError(Object.assign(new Error("aborted"), { name: "AbortError" })), true);
        assert.equal(isTransientRpcError(new Error("sendTransaction returned TRY_AGAIN_LATER")), true);
    });

    it("classifies permanent RPC, HTTP 4xx, simulation, and unknown errors as non-retryable", () => {
        assert.equal(isTransientRpcError(new PermanentRpcError("simulation failed")), false);
        assert.equal(isTransientRpcError({ status: 400 }), false);
        assert.equal(isTransientRpcError({ status: 401 }), false);
        assert.equal(isTransientRpcError({ status: 404 }), false);
        assert.equal(isTransientRpcError({ response: { status: 422 } }), false);
        assert.equal(isTransientRpcError({ code: -32602, message: "Invalid params" }), false);
        assert.equal(isTransientRpcError(new Error("simulation of charge failed: Error(Contract, #8)")), false);
        assert.equal(isTransientRpcError(new Error("transaction abc failed on-chain")), false);
        assert.equal(isTransientRpcError(null), false);
        assert.equal(isTransientRpcError(undefined), false);
    });
});

describe("keeper RPC retry & backoff", () => {
    it("retries transient RPC failures across event ingestion, isDue, and charge", async () => {
        let latestAttempts = 0;
        let eventsAttempts = 0;
        let isDueAttempts = 0;
        let chargeAttempts = 0;

        const chain: KeeperChain = {
            async latestLedger() {
                latestAttempts++;
                if (latestAttempts === 1) {
                    throw Object.assign(new Error("503 Service Unavailable"), { status: 503 });
                }
                return 100;
            },
            async getEvents() {
                eventsAttempts++;
                if (eventsAttempts === 1) {
                    throw Object.assign(new Error("socket reset"), { code: "ECONNRESET" });
                }
                return { events: [ev("a", 95, "subscribed", 1n, 1n)], latestLedger: 100 };
            },
            async isDue() {
                isDueAttempts++;
                if (isDueAttempts < 3) {
                    throw new TransientRpcError("RPC timeout");
                }
                return true;
            },
            async charge(subId) {
                chargeAttempts++;
                if (chargeAttempts === 1) {
                    throw { code: -32603, message: "Internal JSON-RPC error" };
                }
                if (chargeAttempts === 2) {
                    throw new TransientRpcError("sendTransaction for charge returned TRY_AGAIN_LATER");
                }
                return `tx-${subId}`;
            },
        };

        const state: KeeperState = emptyState();
        const { sleep, delays } = makeFakeSleep();

        const result = await tick(
            chain,
            state,
            {
                maxChargesPerTick: 10,
                dryRun: false,
                rpcMaxAttempts: 4,
                rpcRetryBaseDelayMs: 100,
                rpcRetryMaxDelayMs: 1000,
            },
            silent,
            { sleep },
        );

        assert.deepEqual(result, {
            checked: 1,
            due: 1,
            charged: 1,
            failed: 0,
            skipped: 0,
            events: 1,
            cursor: 100,
        });
        assert.equal(latestAttempts, 2);
        assert.equal(eventsAttempts, 2);
        assert.equal(isDueAttempts, 3);
        assert.equal(chargeAttempts, 3);
        assert.deepEqual(delays, [100, 100, 100, 200, 100, 200]);
    });

    it("stops retrying at maxAttempts, caps backoff delay, and continues processing remaining subscriptions", async () => {
        const attemptsBySub = new Map<string, { isDue: number; charge: number }>();
        const bump = (id: string, field: "isDue" | "charge") => {
            const entry = attemptsBySub.get(id) ?? { isDue: 0, charge: 0 };
            entry[field]++;
            attemptsBySub.set(id, entry);
        };

        const chain: KeeperChain = {
            async latestLedger() {
                return 100;
            },
            async getEvents() {
                return { events: [], latestLedger: 100 };
            },
            async isDue(subId) {
                const id = subId.toString();
                bump(id, "isDue");
                if (subId === 1n) {
                    throw new TransientRpcError("RPC timeout");
                }
                return true;
            },
            async charge(subId) {
                const id = subId.toString();
                bump(id, "charge");
                if (subId === 2n) {
                    throw Object.assign(new Error("rate limited"), { status: 429 });
                }
                return `tx-${id}`;
            },
        };

        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2", "3"],
        };
        const { sleep, delays } = makeFakeSleep();

        const result = await tick(
            chain,
            state,
            {
                maxChargesPerTick: 10,
                dryRun: false,
                rpcMaxAttempts: 5,
                rpcRetryBaseDelayMs: 100,
                rpcRetryMaxDelayMs: 250,
            },
            silent,
            { sleep },
        );

        assert.deepEqual(result, {
            checked: 3,
            due: 2,
            charged: 1,
            failed: 2,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(attemptsBySub.get("1"), { isDue: 5, charge: 0 });
        assert.deepEqual(attemptsBySub.get("2"), { isDue: 1, charge: 5 });
        assert.deepEqual(attemptsBySub.get("3"), { isDue: 1, charge: 1 });
        assert.deepEqual(delays, [
            100,
            200,
            250,
            250, // sub 1 isDue exhausted
            100,
            200,
            250,
            250, // sub 2 charge exhausted
        ]);
    });

    it("throws when latestLedger exhausts transient retries", async () => {
        let attempts = 0;
        const chain: KeeperChain = {
            async latestLedger() {
                attempts++;
                throw Object.assign(new Error("gateway timeout"), { status: 504 });
            },
            async getEvents() {
                throw new Error("should not be called");
            },
            async isDue() {
                throw new Error("should not be called");
            },
            async charge() {
                throw new Error("should not be called");
            },
        };

        const state: KeeperState = emptyState();
        const { sleep, delays } = makeFakeSleep();

        await assert.rejects(
            () =>
                tick(
                    chain,
                    state,
                    {
                        maxChargesPerTick: 10,
                        dryRun: false,
                        rpcMaxAttempts: 3,
                        rpcRetryBaseDelayMs: 50,
                        rpcRetryMaxDelayMs: 500,
                    },
                    silent,
                    { sleep },
                ),
            /gateway timeout/,
        );

        assert.equal(attempts, 3);
        assert.deepEqual(delays, [50, 100]);
    });

    it("does not retry permanent errors on isDue or charge and continues the pass", async () => {
        const attemptsBySub = new Map<string, { isDue: number; charge: number }>();
        const bump = (id: string, field: "isDue" | "charge") => {
            const entry = attemptsBySub.get(id) ?? { isDue: 0, charge: 0 };
            entry[field]++;
            attemptsBySub.set(id, entry);
        };

        const chain: KeeperChain = {
            async latestLedger() {
                return 100;
            },
            async getEvents() {
                return { events: [], latestLedger: 100 };
            },
            async isDue(subId) {
                const id = subId.toString();
                bump(id, "isDue");
                if (subId === 1n) {
                    throw new PermanentRpcError("simulation of is_due failed: Error(Contract, #5)");
                }
                return true;
            },
            async charge(subId) {
                const id = subId.toString();
                bump(id, "charge");
                if (subId === 2n) {
                    throw new PermanentRpcError("simulation of charge failed: Error(Contract, #8)");
                }
                return `tx-${id}`;
            },
        };

        const state: KeeperState = {
            ...emptyState(),
            cursor: 100,
            lastEventId: null,
            candidates: ["1", "2", "3"],
        };
        const { sleep, delays } = makeFakeSleep();

        const result = await tick(
            chain,
            state,
            {
                maxChargesPerTick: 10,
                dryRun: false,
                rpcMaxAttempts: 4,
                rpcRetryBaseDelayMs: 100,
                rpcRetryMaxDelayMs: 1000,
            },
            silent,
            { sleep },
        );

        assert.deepEqual(result, {
            checked: 3,
            due: 2,
            charged: 1,
            failed: 2,
            skipped: 0,
            events: 0,
            cursor: 100,
        });
        assert.deepEqual(attemptsBySub.get("1"), { isDue: 1, charge: 0 });
        assert.deepEqual(attemptsBySub.get("2"), { isDue: 1, charge: 1 });
        assert.deepEqual(attemptsBySub.get("3"), { isDue: 1, charge: 1 });
        assert.deepEqual(delays, []);
    });

    it("does not retry permanent errors on getEvents", async () => {
        let attempts = 0;
        const chain: KeeperChain = {
            async latestLedger() {
                return 100;
            },
            async getEvents() {
                attempts++;
                throw { code: -32602, message: "Invalid params" };
            },
            async isDue() {
                return false;
            },
            async charge() {
                return "unused";
            },
        };

        const state: KeeperState = { ...emptyState(), cursor: 90, lastEventId: null, candidates: [] };
        const { sleep, delays } = makeFakeSleep();

        await assert.rejects(
            () =>
                tick(
                    chain,
                    state,
                    {
                        maxChargesPerTick: 10,
                        dryRun: false,
                        rpcMaxAttempts: 4,
                        rpcRetryBaseDelayMs: 100,
                        rpcRetryMaxDelayMs: 1000,
                    },
                    silent,
                    { sleep },
                ),
            (err: unknown) => (err as { code?: number }).code === -32602,
        );

        assert.equal(attempts, 1);
        assert.deepEqual(delays, []);
    });

    it("retries transient errors during reconcile", async () => {
        let attempts = 0;
        const chain = Object.assign(new FakeChain(), {
            async subscriptionCount() {
                attempts++;
                if (attempts === 1) {
                    throw new TransientRpcError("temporary error");
                }
                return 2n;
            },
        });
        const state: KeeperState = emptyState();
        const { sleep, delays } = makeFakeSleep();

        const recovered = await reconcile(
            chain,
            state,
            silent,
            { rpcMaxAttempts: 3, rpcRetryBaseDelayMs: 100, rpcRetryMaxDelayMs: 500 },
            { sleep },
        );

        assert.equal(recovered, 2);
        assert.deepEqual(state.candidates, ["1", "2"]);
        assert.equal(attempts, 2);
        assert.deepEqual(delays, [100]);
    });
});
