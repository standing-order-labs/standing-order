import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TESTNET_PASSPHRASE, checkBalance, formatXlm, isBelowMinimum, type BalanceSource } from "./balance.js";
import type { Logger } from "./logger.js";

const ACCOUNT = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const SECRET = "SDKEBXICVF3MUF33QL4HLO5CATI2F2PLX3ZOCFMISD5HUOMVTFP2SPU6";
const MAINNET = "Public Global Stellar Network ; September 2015";

/** Fake chain holding one balance, in stroops. */
const fakeChain = (stroops: bigint | Error): BalanceSource => ({
    async nativeBalanceStroops(account) {
        assert.equal(account, ACCOUNT);
        if (stroops instanceof Error) throw stroops;
        return stroops;
    },
});

function recorder() {
    const lines: { level: string; msg: string; fields: Record<string, unknown> }[] = [];
    const at =
        (level: string) =>
        (msg: string, fields: Record<string, unknown> = {}) =>
            lines.push({ level, msg, fields });
    const log: Logger = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
    return { log, lines };
}

const xlm = (n: number) => BigInt(Math.round(n * 10_000_000));

describe("low balance warning (#158)", () => {
    it("threshold: below warns, at or above does not", () => {
        assert.equal(isBelowMinimum(xlm(4.9999999), 5), true);
        assert.equal(isBelowMinimum(xlm(5), 5), false);
        assert.equal(isBelowMinimum(xlm(120), 5), false);
        assert.equal(isBelowMinimum(0n, 0), false);
        assert.equal(formatXlm(12_345_678n), "1.2345678");
        assert.equal(formatXlm(50_000_000n), "5");
    });

    it("warns below MIN_BALANCE_XLM, naming the account and never the secret", async () => {
        const { log, lines } = recorder();
        const check = await checkBalance(fakeChain(xlm(2.5)), ACCOUNT, 5, MAINNET, log);
        assert.equal(check?.low, true);
        const warn = lines.find((l) => l.level === "warn");
        assert.ok(warn);
        assert.equal(warn.fields["account"], ACCOUNT);
        assert.equal(warn.fields["balanceXlm"], "2.5");
        assert.equal(warn.fields["hint"], undefined, "no friendbot hint off testnet");
        assert.ok(!JSON.stringify(lines).includes(SECRET));
    });

    it("on testnet the warning points at friendbot", async () => {
        const { log, lines } = recorder();
        await checkBalance(fakeChain(0n), ACCOUNT, 5, TESTNET_PASSPHRASE, log);
        assert.match(
            String(lines.find((l) => l.level === "warn")?.fields["hint"]),
            /friendbot\.stellar\.org\/\?addr=G/,
        );
    });

    it("a healthy balance only logs at debug", async () => {
        const { log, lines } = recorder();
        const check = await checkBalance(fakeChain(xlm(100)), ACCOUNT, 5, TESTNET_PASSPHRASE, log);
        assert.equal(check?.low, false);
        assert.deepEqual(
            lines.map((l) => l.level),
            ["debug"],
        );
    });

    it("a failed read is a warning, not a crash", async () => {
        const { log, lines } = recorder();
        assert.equal(await checkBalance(fakeChain(new Error("account not found")), ACCOUNT, 5, MAINNET, log), null);
        assert.match(lines[0]!.msg, /could not read keeper balance/);
    });
});
