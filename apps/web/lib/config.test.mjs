import { test } from "node:test";
import assert from "node:assert/strict";

// Mirrors the logic in config.ts (kept dependency-free, no TS loader required
// for the repo's `node --test` runner). If config.ts's behavior changes,
// update this file alongside it.
function clean(value) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function getSiteConfig(env) {
  const network = clean(env.NEXT_PUBLIC_NETWORK) ?? "testnet";
  return {
    contractId: clean(env.NEXT_PUBLIC_CONTRACT_ID),
    network,
    explorerBase: clean(env.NEXT_PUBLIC_EXPLORER_BASE) ?? `https://stellar.expert/explorer/${network}`,
    repoUrl: "https://github.com/standing-order-labs/standing-order",
  };
}

function contractUrl(config) {
  return config.contractId ? `${config.explorerBase}/contract/${config.contractId}` : null;
}

test("getSiteConfig defaults to testnet and stellar.expert when env is empty", () => {
  const config = getSiteConfig({});
  assert.equal(config.network, "testnet");
  assert.equal(config.explorerBase, "https://stellar.expert/explorer/testnet");
  assert.equal(config.contractId, null);
  assert.equal(config.repoUrl, "https://github.com/standing-order-labs/standing-order");
});

test("getSiteConfig trims whitespace-only env vars to null/defaults", () => {
  const config = getSiteConfig({
    NEXT_PUBLIC_CONTRACT_ID: "   ",
    NEXT_PUBLIC_NETWORK: "  ",
    NEXT_PUBLIC_EXPLORER_BASE: "   ",
  });
  assert.equal(config.contractId, null);
  assert.equal(config.network, "testnet");
  assert.equal(config.explorerBase, "https://stellar.expert/explorer/testnet");
});

test("getSiteConfig passes through explicit, trimmed values", () => {
  const config = getSiteConfig({
    NEXT_PUBLIC_CONTRACT_ID: "  CABC123  ",
    NEXT_PUBLIC_NETWORK: " public ",
    NEXT_PUBLIC_EXPLORER_BASE: " https://custom.example/explorer ",
  });
  assert.equal(config.contractId, "CABC123");
  assert.equal(config.network, "public");
  assert.equal(config.explorerBase, "https://custom.example/explorer");
});

test("contractUrl builds an explorer link when a contract id is set", () => {
  const config = {
    contractId: "CABC123",
    network: "testnet",
    explorerBase: "https://stellar.expert/explorer/testnet",
    repoUrl: "https://github.com/standing-order-labs/standing-order",
  };
  assert.equal(contractUrl(config), "https://stellar.expert/explorer/testnet/contract/CABC123");
});

test("contractUrl returns null when no contract id is configured", () => {
  const config = {
    contractId: null,
    network: "testnet",
    explorerBase: "https://stellar.expert/explorer/testnet",
    repoUrl: "https://github.com/standing-order-labs/standing-order",
  };
  assert.equal(contractUrl(config), null);
});
