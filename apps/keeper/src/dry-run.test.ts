// Dry-run simulates the charge (#171).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Keypair, nativeToScVal } from "@stellar/stellar-sdk";

import { StellarChain, type ChargeSimulation, type KeeperChain } from "./chain.js";
import { reportDryRunCharge } from "./dry-run.js";
import { FakeRpc, chainConfig, simError, simSuccess } from "./fake-rpc.test-support.js";
import { tick } from "./keeper.js";
import type { Logger } from "./logger.js";
import { EMPTY_STATE } from "./state.js";

type Line = { level: string; msg: string; fields: Record<string, unknown> };
function recorder(): Logger & { lines: Line[] } {
    const lines: Line[] = [];
    const at =
        (level: string) =>
        (msg: string, fields: Record<string, unknown> = {}) =>
            void lines.push({ level, msg, fields });
    return { lines, debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}

function chainWith(simulate?: (subId: bigint) => Promise<ChargeSimulation>): KeeperChain {
    return {
        latestLedger: async () => 0,
        getEvents: async () => ({ events: [], latestLedger: 0 }),
        isDue: async () => true,
        charge: async () => {
            throw new Error("charge must not be called in dry-run");
        },
        ...(simulate ? { simulateCharge: simulate } : {}),
    };
}

describe("reportDryRunCharge", () => {
    it("logs that the charge would succeed, with the resource fee", async () => {
        const log = recorder();
        const outcome = await reportDryRunCharge(
            chainWith(async () => ({ ok: true, minResourceFee: "4321" })),
            7n,
            log,
        );
        assert.equal(outcome, "would-succeed");
        assert.deepEqual(log.lines, [
            { level: "info", msg: "dry run: charge would succeed", fields: { subId: 7n, minResourceFee: "4321" } },
        ]);
    });

    it("logs that the charge would fail, with the error code and name", async () => {
        const log = recorder();
        const sim: ChargeSimulation = {
            ok: false,
            error: "HostError: Error(Contract, #8)",
            code: "Contract#8",
            name: "PaymentFailed",
        };
        const outcome = await reportDryRunCharge(
            chainWith(async () => sim),
            7n,
            log,
        );
        assert.equal(outcome, "would-fail");
        assert.deepEqual(log.lines, [
            {
                level: "warn",
                msg: "dry run: charge would fail",
                fields: {
                    subId: 7n,
                    code: "Contract#8",
                    reason: "PaymentFailed",
                    error: "HostError: Error(Contract, #8)",
                },
            },
        ]);
    });

    it("logs when the simulation itself cannot run", async () => {
        const log = recorder();
        const outcome = await reportDryRunCharge(
            chainWith(async () => {
                throw new Error("connect ECONNREFUSED");
            }),
            7n,
            log,
        );
        assert.equal(outcome, "unknown");
        assert.equal(log.lines[0]!.msg, "dry run: charge simulation failed");
        assert.equal(log.lines[0]!.fields["error"], "connect ECONNREFUSED");
    });

    it("falls back to 'subscription is due' for a chain without simulateCharge", async () => {
        const log = recorder();
        assert.equal(await reportDryRunCharge(chainWith(), 7n, log), "unknown");
        assert.equal(log.lines[0]!.msg, "dry run: subscription is due");
    });
});

describe("dry-run tick against a fake RPC server", () => {
    it("simulates each due charge with the real charge call and never signs or sends", async () => {
        const keeper = Keypair.random();
        const fake = new FakeRpc(keeper.publicKey());
        const chain = new StellarChain(chainConfig(keeper), { server: fake.server });
        const state = { ...EMPTY_STATE, cursor: 100, candidates: ["1", "2"] };
        // is_due(1) = true, simulate charge(1) succeeds; is_due(2) = true, simulate charge(2) fails.
        fake.simulateResponses.push(
            simSuccess(nativeToScVal(true)),
            simSuccess(undefined, "777"),
            simSuccess(nativeToScVal(true)),
            simError("HostError: Error(Contract, #8)\n\nEvent log (newest first): ..."),
        );
        const log = recorder();

        const result = await tick(chain, state, { maxChargesPerTick: 25, dryRun: true }, log, { gapWindow: 1_000 });

        assert.equal(result.due, 2);
        assert.equal(result.charged, 0);
        assert.ok(!fake.calls.includes("sendTransaction"), "nothing was sent");
        assert.ok(!fake.calls.includes("getTransaction"));
        for (const tx of fake.simulated) assert.equal(tx.signatures.length, 0, "nothing was signed");

        // The simulated charge is the same contract call a real charge makes.
        const chargeOps = [fake.simulated[1]!, fake.simulated[3]!].map((tx) => tx.operations[0]!);
        for (const op of chargeOps) assert.equal(op.type, "invokeHostFunction");

        const dry = log.lines.filter((l) => l.msg.startsWith("dry run"));
        assert.deepEqual(
            dry.map((l) => [l.msg, l.fields["subId"], l.fields["code"], l.fields["reason"]]),
            [
                ["dry run: charge would succeed", 1n, undefined, undefined],
                ["dry run: charge would fail", 2n, "Contract#8", "PaymentFailed"],
            ],
        );
    });

    it("builds the simulated charge exactly like a real charge", async () => {
        const keeper = Keypair.random();
        const simFake = new FakeRpc(keeper.publicKey());
        simFake.simulateResponses.push(simSuccess());
        await new StellarChain(chainConfig(keeper), { server: simFake.server }).simulateCharge(42n);

        const realFake = new FakeRpc(keeper.publicKey());
        realFake.simulateResponses.push(simError("HostError: Error(Contract, #7)"));
        await assert.rejects(new StellarChain(chainConfig(keeper), { server: realFake.server }).charge(42n));

        assert.equal(
            simFake.simulated[0]!.toEnvelope().toXDR("base64"),
            realFake.simulated[0]!.toEnvelope().toXDR("base64"),
            "dry run simulates the identical transaction charge() simulates before signing",
        );
    });
});
