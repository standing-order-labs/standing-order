import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";

import type { EventPage, KeeperChain, KeeperEvent } from "./chain.js";
import type { Logger } from "./logger.js";
import { tick } from "./keeper.js";
import { emptyState, applyEvent, loadState, saveState, type KeeperState } from "./state.js";

const silent: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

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
    if (this.failCharge.has(id)) {
      throw new Error(`charge failed for ${id}`);
    }
    this.charged.push(id);
    return `tx-${id}`;
  }
}

function ev(
  id: string,
  ledger: number,
  name: KeeperEvent["name"],
  subId?: bigint,
  planId?: bigint,
): KeeperEvent {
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
    assert.ok(skippedPerTick.some((n) => n === 1), "skips are counted in the tick result");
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
