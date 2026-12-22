// StellarChain error handling against a fake RPC server (#172). No test
// touches the network: every RPC call goes to FakeRpc.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Keypair, nativeToScVal, rpc } from "@stellar/stellar-sdk";

import { StellarChain } from "./chain.js";
import { FakeRpc, chainConfig, simError, simSuccess, txResult } from "./fake-rpc.test-support.js";

const { SUCCESS, FAILED, NOT_FOUND } = rpc.Api.GetTransactionStatus;

function setup(opts: { confirmAttempts?: number } = {}) {
    const keeper = Keypair.random();
    const fake = new FakeRpc(keeper.publicKey());
    let waits = 0;
    const chain = new StellarChain(chainConfig(keeper), {
        server: fake.server,
        confirmAttempts: opts.confirmAttempts ?? 3,
        wait: async () => {
            waits++;
        },
    });
    return { keeper, fake, chain, waits: () => waits };
}

describe("StellarChain construction", () => {
    it("uses the injected server and keeps the keeper key", async () => {
        const { keeper, fake, chain } = setup();
        assert.equal(chain.publicKey, keeper.publicKey());
        assert.equal(await chain.latestLedger(), 100);
        assert.deepEqual(fake.calls, ["getLatestLedger"]);
    });

    it("still builds its own rpc.Server when no server is injected (default unchanged)", () => {
        const chain = new StellarChain(chainConfig());
        assert.ok(chain.publicKey.startsWith("G"));
    });
});

describe("StellarChain.charge", () => {
    it("success: simulates, signs with the keeper key, sends, waits for SUCCESS and returns the hash", async () => {
        const { keeper, fake, chain, waits } = setup();
        fake.simulateResponses.push(simSuccess(undefined, "5000"));
        fake.getTransactionStatuses.push(NOT_FOUND, SUCCESS);

        const hash = await chain.charge(7n);

        assert.deepEqual(fake.calls, [
            "getAccount",
            "simulateTransaction",
            "sendTransaction",
            "getTransaction",
            "getTransaction",
        ]);
        const sent = fake.sent[0]!;
        assert.equal(hash, Buffer.from(sent.hash()).toString("hex"));
        assert.equal(sent.signatures.length, 1);
        assert.ok(
            keeper.verify(Buffer.from(sent.hash()), Buffer.from(sent.signatures[0]!.signature.value)),
            "signed by the keeper",
        );
        assert.ok(
            Number(sent.fee) >= 5000,
            `the simulated resource fee was assembled into the transaction (fee ${sent.fee}, before ${fake.simulated[0]!.fee})`,
        );
        assert.equal(waits(), 1, "waited once between the two polls");
    });

    it("sendTransaction ERROR: throws with the status and result code, never polls", async () => {
        const { fake, chain } = setup();
        fake.simulateResponses.push(simSuccess());
        fake.sendResponses.push({ status: "ERROR", errorResult: txResult(-5) });
        await assert.rejects(chain.charge(7n), /sendTransaction for charge returned ERROR \(txBadSeq\)/);
        assert.ok(!fake.calls.includes("getTransaction"));
    });

    it("sendTransaction TRY_AGAIN_LATER: throws, never polls", async () => {
        const { fake, chain } = setup();
        fake.simulateResponses.push(simSuccess());
        fake.sendResponses.push({ status: "TRY_AGAIN_LATER" });
        await assert.rejects(chain.charge(7n), /sendTransaction for charge returned TRY_AGAIN_LATER$/);
        assert.ok(!fake.calls.includes("getTransaction"));
    });

    it("a transaction that fails on chain: throws with its hash", async () => {
        const { fake, chain } = setup();
        fake.simulateResponses.push(simSuccess());
        fake.getTransactionStatuses.push(NOT_FOUND, FAILED);
        await assert.rejects(chain.charge(7n), /transaction [0-9a-f]{64} failed on-chain/);
    });

    it("timeout while waiting: gives up after confirmAttempts polls", async () => {
        const { fake, chain, waits } = setup({ confirmAttempts: 4 });
        fake.simulateResponses.push(simSuccess());
        // getTransaction keeps answering NOT_FOUND.
        await assert.rejects(chain.charge(7n), /transaction [0-9a-f]{64} was not confirmed in time/);
        assert.equal(fake.calls.filter((c) => c === "getTransaction").length, 4);
        assert.equal(waits(), 4);
    });

    it("simulation error: throws with the contract error name, and signs and sends nothing", async () => {
        const { fake, chain } = setup();
        fake.simulateResponses.push(
            simError("HostError: Error(Contract, #8)\n\nEvent log (newest first):\n   0: [Diagnostic Event] ..."),
        );
        await assert.rejects(chain.charge(7n), (err: Error) => {
            assert.equal(err.message, "simulation of charge failed: HostError: Error(Contract, #8) (PaymentFailed)");
            return true;
        });
        assert.deepEqual(fake.calls, ["getAccount", "simulateTransaction"]);
        assert.equal(fake.simulated[0]!.signatures.length, 0);
    });
});

describe("StellarChain.isDue", () => {
    it("returns the simulated boolean", async () => {
        const { fake, chain } = setup();
        fake.simulateResponses.push(simSuccess(nativeToScVal(true)), simSuccess(nativeToScVal(false)));
        assert.equal(await chain.isDue(1n), true);
        assert.equal(await chain.isDue(2n), false);
        assert.ok(!fake.calls.includes("sendTransaction"));
    });

    it("simulation error: throws with the first line and the contract error name", async () => {
        const { fake, chain } = setup();
        fake.simulateResponses.push(simError("HostError: Error(Contract, #5)\n\nEvent log (newest first): ..."));
        await assert.rejects(
            chain.isDue(99n),
            /^PermanentRpcError: simulation of is_due failed: HostError: Error\(Contract, #5\) \(SubscriptionNotFound\)$/,
        );
    });

    it("simulation error without a contract code: keeps the message", async () => {
        const { fake, chain } = setup();
        fake.simulateResponses.push(simError("HostError: Error(Budget, ExceededLimit)"));
        await assert.rejects(
            chain.isDue(1n),
            /simulation of is_due failed: HostError: Error\(Budget, ExceededLimit\)$/,
        );
    });

    it("an RPC failure propagates", async () => {
        const { fake, chain } = setup();
        fake.getAccount = async () => {
            throw new Error("connect ECONNREFUSED");
        };
        await assert.rejects(chain.isDue(1n), /ECONNREFUSED/);
    });
});
