import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";

import type { EventPage, KeeperChain, KeeperEvent } from "./chain.js";
import type { Logger } from "./logger.js";
import { tick } from "./keeper.js";
import { EMPTY_STATE, applyEvent, loadState, saveState, type KeeperState } from "./state.js";

const silent: Logger = { info: () => {}, warn: () => {}, error: () => {} };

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
    const state: KeeperState = { ...EMPTY_STATE };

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
    const state: KeeperState = { ...EMPTY_STATE };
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
    const state: KeeperState = { ...EMPTY_STATE };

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
      events: 0,
      cursor: 100,
    });
    assert.deepEqual(chain.charged, []);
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
      const state: KeeperState = { ...EMPTY_STATE };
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
    const state: KeeperState = { cursor: 10, lastEventId: null, candidates: [] };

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
    const state: KeeperState = { ...EMPTY_STATE };
    const res = await tick(chain, state, mkCfg(), silent, { backfillWindow: 1_000 });
    assert.equal(res.events, 1);
    assert.deepEqual(state.candidates, ["2"]);
  });
});

describe("state.applyEvent", () => {
  it("is idempotent", () => {
    const s: KeeperState = { ...EMPTY_STATE };
    const e = { name: "subscribed", subId: 1n, planId: 1n };
    applyEvent(s, e);
    applyEvent(s, e);
    assert.deepEqual(s.candidates, ["1"]);
  });
});
