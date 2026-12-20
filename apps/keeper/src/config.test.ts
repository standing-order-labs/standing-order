import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "./config.js";

const VALID_CONTRACT_ID = "CCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCW";
const VALID_SECRET = "SDKEBXICVF3MUF33QL4HLO5CATI2F2PLX3ZOCFMISD5HUOMVTFP2SPU6";

function baseEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
    NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
    CONTRACT_ID: VALID_CONTRACT_ID,
    KEEPER_SECRET: VALID_SECRET,
    ...overrides,
  };
}

describe("loadConfig", () => {
  it("loads valid values unchanged", () => {
    const cfg = loadConfig(baseEnv());
    assert.equal(cfg.contractId, VALID_CONTRACT_ID);
    assert.equal(cfg.keeperSecret, VALID_SECRET);
    assert.equal(cfg.rpcUrl, "https://soroban-testnet.stellar.org");
  });

  it("rejects an invalid CONTRACT_ID and names the variable", () => {
    assert.throws(
      () => loadConfig(baseEnv({ CONTRACT_ID: "not-a-contract" })),
      (err: Error) => {
        assert.match(err.message, /CONTRACT_ID/);
        return true;
      },
    );
  });

  it("rejects a public key as CONTRACT_ID", () => {
    assert.throws(
      () => loadConfig(baseEnv({ CONTRACT_ID: "GB2HOZBDA4AKRZPUSOC5NDIY2LC7EQPE43FHJMCFVBYOVJLJXD463NMV" })),
      (err: Error) => {
        assert.match(err.message, /CONTRACT_ID/);
        return true;
      },
    );
  });

  it("rejects an invalid KEEPER_SECRET without echoing the secret", () => {
    const badSecret = "definitely-not-valid";
    assert.throws(
      () => loadConfig(baseEnv({ KEEPER_SECRET: badSecret })),
      (err: Error) => {
        assert.match(err.message, /KEEPER_SECRET/);
        assert.ok(!err.message.includes(badSecret), "error message must not contain the secret value");
        return true;
      },
    );
  });

  it("rejects a public key as KEEPER_SECRET", () => {
    assert.throws(
      () => loadConfig(baseEnv({ KEEPER_SECRET: "GB2HOZBDA4AKRZPUSOC5NDIY2LC7EQPE43FHJMCFVBYOVJLJXD463NMV" })),
      (err: Error) => {
        assert.match(err.message, /KEEPER_SECRET/);
        return true;
      },
    );
  });

  it("still rejects missing CONTRACT_ID", () => {
    assert.throws(
      () => loadConfig(baseEnv({ CONTRACT_ID: "" })),
      /Missing required environment variable CONTRACT_ID/,
    );
  });

  it("still rejects missing KEEPER_SECRET", () => {
    assert.throws(
      () => loadConfig(baseEnv({ KEEPER_SECRET: "" })),
      /Missing required environment variable KEEPER_SECRET/,
    );
  });

  it("defaults POLL_JITTER_PERCENT to 0", () => {
    assert.equal(loadConfig(baseEnv()).pollJitterPercent, 0);
    assert.equal(loadConfig(baseEnv({ POLL_JITTER_PERCENT: " " })).pollJitterPercent, 0);
  });

  it("accepts POLL_JITTER_PERCENT across the allowed range", () => {
    for (const value of [0, 25, 50]) {
      assert.equal(
        loadConfig(baseEnv({ POLL_JITTER_PERCENT: String(value) })).pollJitterPercent,
        value,
      );
    }
  });

  it("rejects invalid jitter percentages", () => {
    for (const value of ["-1", "51", "1.5", "abc", "0x10", "1e-999"]) {
      assert.throws(() => loadConfig(baseEnv({ POLL_JITTER_PERCENT: value })), /POLL_JITTER_PERCENT/);
    }
  });

  it("rejects a poll interval that can overflow the timer after jitter", () => {
    const env = baseEnv({ POLL_INTERVAL_SECONDS: "1431656" });
    assert.equal(loadConfig(env).pollIntervalMs, 1_431_656_000);
    assert.throws(
      () => loadConfig({ ...env, POLL_JITTER_PERCENT: "50" }),
      /POLL_INTERVAL_SECONDS including jitter/,
    );
  });
});
