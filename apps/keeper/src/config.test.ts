import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    ConfigError,
    createStartupSummary,
    DEFAULT_HEALTH_HOST,
    DEFAULT_HEALTH_PORT,
    DEFAULT_RPC_MAX_ATTEMPTS,
    DEFAULT_RPC_RETRY_BASE_DELAY_MS,
    DEFAULT_RPC_RETRY_MAX_DELAY_MS,
    loadConfig,
} from "./config.js";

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

    it("uses documented retry defaults when retry env vars are omitted", () => {
        const cfg = loadConfig(baseEnv());
        assert.equal(cfg.rpcMaxAttempts, DEFAULT_RPC_MAX_ATTEMPTS);
        assert.equal(cfg.rpcRetryBaseDelayMs, DEFAULT_RPC_RETRY_BASE_DELAY_MS);
        assert.equal(cfg.rpcRetryMaxDelayMs, DEFAULT_RPC_RETRY_MAX_DELAY_MS);
    });

    it("parses custom retry settings and rejects invalid bounds", () => {
        const cfg = loadConfig(
            baseEnv({
                RPC_MAX_ATTEMPTS: "6",
                RPC_RETRY_BASE_DELAY_MS: "200",
                RPC_RETRY_MAX_DELAY_MS: "2000",
            }),
        );
        assert.equal(cfg.rpcMaxAttempts, 6);
        assert.equal(cfg.rpcRetryBaseDelayMs, 200);
        assert.equal(cfg.rpcRetryMaxDelayMs, 2000);

        assert.throws(
            () => loadConfig(baseEnv({ RPC_MAX_ATTEMPTS: "0" })),
            /RPC_MAX_ATTEMPTS must be a positive integer/,
        );
        assert.throws(
            () =>
                loadConfig(
                    baseEnv({
                        RPC_RETRY_BASE_DELAY_MS: "1000",
                        RPC_RETRY_MAX_DELAY_MS: "500",
                    }),
                ),
            /RPC_RETRY_MAX_DELAY_MS \(500\) must be >= RPC_RETRY_BASE_DELAY_MS \(1000\)/,
        );
    });

    it("loads the shutdown grace period with a 30-second default", () => {
        assert.equal(loadConfig(baseEnv()).shutdownGraceSeconds, 30);
        assert.equal(loadConfig(baseEnv({ SHUTDOWN_GRACE_SECONDS: "45" })).shutdownGraceSeconds, 45);
    });
});

describe("createStartupSummary", () => {
    it("includes non-secret configuration and omits secrets and RPC credentials", () => {
        const secret = "SDKEBXICVF3MUF33QL4HLO5CATI2F2PLX3ZOCFMISD5HUOMVTFP2SPU6";
        const rpcUrl = "https://rpc-user:rpc-password@example.test/path";
        const cfg = loadConfig(baseEnv({ KEEPER_SECRET: secret, STELLAR_RPC_URL: rpcUrl }));
        const summary = JSON.stringify(createStartupSummary(cfg, "/var/lib/keeper/state.json"));

        assert.match(summary, /"network":"testnet"/);
        assert.match(summary, /"contractId":"CCV2/);
        assert.match(summary, /"pollIntervalSeconds":60/);
        assert.match(summary, /"chargeLimit":25/);
        assert.match(summary, /"dryRun":false/);
        assert.match(summary, /"statePath":"\/var\/lib\/keeper\/state.json"/);
        assert.ok(!summary.includes(secret), "summary must not contain the keeper secret");
        assert.ok(!summary.includes(rpcUrl), "summary must not contain the RPC URL or credentials");
    });
});

describe("loadConfig: MIN_BALANCE_XLM and LOG_LEVEL", () => {
    it("defaults to 5 XLM and info", () => {
        const cfg = loadConfig(baseEnv());
        assert.equal(cfg.minBalanceXlm, 5);
        assert.equal(cfg.logLevel, "info");
    });

    it("reads both, and rejects bad values", () => {
        const cfg = loadConfig(baseEnv({ MIN_BALANCE_XLM: "12.5", LOG_LEVEL: "debug" }));
        assert.equal(cfg.minBalanceXlm, 12.5);
        assert.equal(cfg.logLevel, "debug");
        assert.throws(() => loadConfig(baseEnv({ MIN_BALANCE_XLM: "lots" })), /MIN_BALANCE_XLM/);
        assert.throws(() => loadConfig(baseEnv({ LOG_LEVEL: "loud" })), /LOG_LEVEL/);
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
            assert.throws(
                () => loadConfig(baseEnv({ POLL_JITTER_PERCENT: bad })),
                (err: unknown) => {
                    assert.ok(err instanceof ConfigError);
                    assert.match(err.message, /POLL_JITTER_PERCENT must be an integer from 0 to 50/);
                    return true;
                },
            );
        }
    });

    it("reads FAILURE_THRESHOLD and rejects zero", () => {
        assert.equal(loadConfig(baseEnv({ FAILURE_THRESHOLD: "5" })).failureThreshold, 5);
        assert.throws(() => loadConfig(baseEnv({ FAILURE_THRESHOLD: "0" })), ConfigError);
    });
});
