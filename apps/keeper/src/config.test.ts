import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HEALTH_HOST, DEFAULT_HEALTH_PORT, loadConfig } from "./config.js";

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

  it("uses documented health endpoint defaults and validates overrides", () => {
    const defaults = loadConfig(baseEnv());
    assert.equal(defaults.healthHost, DEFAULT_HEALTH_HOST);
    assert.equal(defaults.healthPort, DEFAULT_HEALTH_PORT);

    const custom = loadConfig(baseEnv({ HEALTH_HOST: "0.0.0.0", HEALTH_PORT: "9090" }));
    assert.equal(custom.healthHost, "0.0.0.0");
    assert.equal(custom.healthPort, 9090);

    const disabled = loadConfig(baseEnv({ HEALTH_PORT: "0" }));
    assert.equal(disabled.healthPort, 0);

    for (const badPort of ["-1", "65536", "abc"]) {
      assert.throws(
        () => loadConfig(baseEnv({ HEALTH_PORT: badPort })),
        /HEALTH_PORT must be an integer between 0 and 65535/,
      );
    }
  });
});
