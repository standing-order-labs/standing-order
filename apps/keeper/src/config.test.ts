import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ConfigError, loadConfig } from "./config.js";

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
});

describe("loadConfig: POLL_JITTER_PERCENT and FAILURE_THRESHOLD", () => {
  it("defaults to no jitter and a threshold of 3", () => {
    const cfg = loadConfig(baseEnv());
    assert.equal(cfg.pollJitterPercent, 0);
    assert.equal(cfg.failureThreshold, 3);
  });

  it("accepts 0-50 jitter and rejects anything else as a ConfigError", () => {
    assert.equal(loadConfig(baseEnv({ POLL_JITTER_PERCENT: "50" })).pollJitterPercent, 50);
    for (const bad of ["51", "-1", "12.5", "lots"]) {
      assert.throws(() => loadConfig(baseEnv({ POLL_JITTER_PERCENT: bad })), (err: unknown) => {
        assert.ok(err instanceof ConfigError);
        assert.match(err.message, /POLL_JITTER_PERCENT must be an integer from 0 to 50/);
        return true;
      });
    }
  });

  it("reads FAILURE_THRESHOLD and rejects zero", () => {
    assert.equal(loadConfig(baseEnv({ FAILURE_THRESHOLD: "5" })).failureThreshold, 5);
    assert.throws(() => loadConfig(baseEnv({ FAILURE_THRESHOLD: "0" })), ConfigError);
  });
});
