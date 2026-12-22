import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CONFIG_ERROR_EXIT_CODE, NetworkMismatchError, assertSameNetwork, type NetworkSource } from "./network.js";

const TESTNET = "Test SDF Network ; September 2015";
const MAINNET = "Public Global Stellar Network ; September 2015";

/** A fake RPC server that reports one network. */
const fakeServer = (passphrase: string): NetworkSource & { calls: number } => {
    const server = {
        calls: 0,
        async getNetwork() {
            server.calls++;
            return { passphrase };
        },
    };
    return server;
};

describe("network check (#157)", () => {
    it("passes when the RPC serves NETWORK_PASSPHRASE", async () => {
        const server = fakeServer(TESTNET);
        await assertSameNetwork(server, TESTNET);
        assert.equal(server.calls, 1);
    });

    it("refuses a mismatch with exit code 2 and a message naming both values", async () => {
        await assert.rejects(assertSameNetwork(fakeServer(MAINNET), TESTNET), (err: unknown) => {
            assert.ok(err instanceof NetworkMismatchError);
            assert.equal(err.exitCode, 2);
            assert.equal(CONFIG_ERROR_EXIT_CODE, 2);
            assert.match(err.message, new RegExp(`NETWORK_PASSPHRASE is "${TESTNET}"`));
            assert.match(err.message, new RegExp(`the RPC serves "${MAINNET}"`));
            return true;
        });
    });

    it("an RPC failure is not mistaken for a mismatch", async () => {
        const down: NetworkSource = {
            getNetwork: async () => {
                throw new Error("ECONNREFUSED");
            },
        };
        await assert.rejects(
            assertSameNetwork(down, TESTNET),
            (err: unknown) => !(err instanceof NetworkMismatchError),
        );
    });
});
