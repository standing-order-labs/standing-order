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
  charged: string[] = [];

  async latestLedger(): Promise<number> {
    return this.latest;
  }
  async getEvents(fromLedger: number, toLedger: number): Promise<EventPage> {
    const events = this.events.filter((e) => e.ledger >= fromLedger && e.ledger <= toLedger);
    return { events, latestLedger: this.latest };
  }
  async isDue(subId: bigint): Promise<boolean> {
    return this.due.has(subId.toString());
  }
  async charge(subId: bigint): Promise<string> {
    this.charged.push(subId.toString());
    return `tx-${subId}`;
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
