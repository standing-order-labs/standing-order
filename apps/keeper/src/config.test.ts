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

  it("defaults FEE_STROOPS and TX_TIMEOUT_SECONDS when unset", () => {
    const cfg = loadConfig(baseEnv());
    assert.equal(cfg.feeStroops, 100);
    assert.equal(cfg.txTimeoutSeconds, 30);
  });

  it("accepts valid explicit FEE_STROOPS and TX_TIMEOUT_SECONDS", () => {
    const cfg = loadConfig(baseEnv({ FEE_STROOPS: "5000", TX_TIMEOUT_SECONDS: "120" }));
    assert.equal(cfg.feeStroops, 5000);
    assert.equal(cfg.txTimeoutSeconds, 120);
  });

  it("rejects a non-positive FEE_STROOPS and names the variable", () => {
    assert.throws(
      () => loadConfig(baseEnv({ FEE_STROOPS: "0" })),
      (err: Error) => {
        assert.match(err.message, /FEE_STROOPS/);
        return true;
      },
    );
  });

  it("rejects a non-integer TX_TIMEOUT_SECONDS and names the variable", () => {
    assert.throws(
      () => loadConfig(baseEnv({ TX_TIMEOUT_SECONDS: "12.5" })),
      (err: Error) => {
        assert.match(err.message, /TX_TIMEOUT_SECONDS/);
        return true;
      },
    );
  });

  it("rejects a non-numeric FEE_STROOPS and names the variable", () => {
    assert.throws(
      () => loadConfig(baseEnv({ FEE_STROOPS: "not-a-number" })),
      (err: Error) => {
        assert.match(err.message, /FEE_STROOPS/);
        return true;
      },
    );
  });
});
