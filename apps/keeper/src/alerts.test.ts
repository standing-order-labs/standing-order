// Webhook alert when a subscription keeps failing (#175). The webhook is a
// fake `fetch`; nothing leaves the process.
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

import {
    ALERT_MIN_INTERVAL_MS,
    FailureAlerter,
    alertConfigFromEnv,
    alertErrorCode,
    type AlertConfig,
} from "./alerts.js";
import type { EventPage, KeeperChain } from "./chain.js";
import { tick } from "./keeper.js";
import type { Logger } from "./logger.js";
import { emptyState } from "./state.js";

const KEEPER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const SECRET_URL = "https://hooks.example.com/services/T000/B000/s3cr3t-token?key=abc";

type Line = { level: string; msg: string; fields: Record<string, unknown> };
function recorder(): Logger & { lines: Line[] } {
    const lines: Line[] = [];
    const at =
        (level: string) =>
        (msg: string, fields: Record<string, unknown> = {}) =>
            void lines.push({ level, msg, fields });
    return { lines, debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}

type Call = { url: string; init: RequestInit };
function fakeFetch(respond: (call: Call) => Promise<Response> = async () => new Response(null, { status: 204 })) {
    const calls: Call[] = [];
    const fn = (async (url: URL | string, init: RequestInit = {}) => {
        const call = { url: String(url), init };
        calls.push(call);
        return respond(call);
    }) as typeof fetch;
    return { fn, calls };
}

function setup(opts: { threshold?: number; respond?: (call: Call) => Promise<Response>; timeoutMs?: number } = {}) {
    const cfg: AlertConfig = { url: new URL(SECRET_URL), threshold: opts.threshold ?? 3 };
    const log = recorder();
    const web = fakeFetch(opts.respond);
    let now = 1_000_000;
    const alerter = new FailureAlerter(cfg, KEEPER, log, { fetch: web.fn, now: () => now, timeoutMs: opts.timeoutMs });
    return { alerter, log, web, advance: (ms: number) => void (now += ms) };
}

const paymentFailed = new Error(
    "simulation of charge failed: HostError: Error(Contract, #8)\n    at secret stack frame",
);

describe("WEBHOOK_URL / FAILURE_ALERT_THRESHOLD", () => {
    it("is off without WEBHOOK_URL and defaults the threshold to 5", () => {
        assert.equal(alertConfigFromEnv({}), null);
        assert.equal(alertConfigFromEnv({ WEBHOOK_URL: "https://h.example/x" })!.threshold, 5);
        assert.equal(
            alertConfigFromEnv({ WEBHOOK_URL: "https://h.example/x", FAILURE_ALERT_THRESHOLD: "2" })!.threshold,
            2,
        );
    });

    it("accepts https only, and errors never echo the URL", () => {
        assert.throws(
            () => alertConfigFromEnv({ WEBHOOK_URL: "http://h.example/s3cr3t" }),
            (err: Error) => {
                assert.equal(err.message, "WEBHOOK_URL must use https://");
                return true;
            },
        );
        assert.throws(
            () => alertConfigFromEnv({ WEBHOOK_URL: "not a url s3cr3t" }),
            (err: Error) => !err.message.includes("s3cr3t"),
        );
        assert.throws(
            () => alertConfigFromEnv({ WEBHOOK_URL: "https://h.example", FAILURE_ALERT_THRESHOLD: "0" }),
            /positive integer/,
        );
    });
});

describe("alertErrorCode", () => {
    it("reduces an error to a short code, never its message", () => {
        assert.equal(alertErrorCode(paymentFailed), "Contract#8");
        assert.equal(
            alertErrorCode(new Error("sendTransaction for charge returned TRY_AGAIN_LATER")),
            "TRY_AGAIN_LATER",
        );
        assert.equal(alertErrorCode(new Error("sendTransaction for charge returned ERROR")), "SEND_ERROR");
        assert.equal(alertErrorCode(new Error("transaction abc failed on-chain")), "TX_FAILED");
        assert.equal(alertErrorCode(new Error("transaction abc was not confirmed in time")), "TX_TIMEOUT");
        assert.equal(alertErrorCode(new Error("connect ECONNREFUSED 10.0.0.1:443")), "UNKNOWN");
    });
});

describe("FailureAlerter", () => {
    it("POSTs once the threshold of consecutive failures is reached, with only id, code and keeper key", async () => {
        const { alerter, web } = setup({ threshold: 3 });
        alerter.record(7n, { ok: false, error: paymentFailed });
        alerter.record(7n, { ok: false, error: paymentFailed });
        assert.equal(web.calls.length, 0, "below the threshold");
        alerter.record(7n, { ok: false, error: paymentFailed });
        await alerter.flush();

        assert.equal(web.calls.length, 1);
        const { url, init } = web.calls[0]!;
        assert.equal(url, SECRET_URL);
        assert.equal(init.method, "POST");
        assert.deepEqual(init.headers, { "content-type": "application/json" });
        assert.deepEqual(JSON.parse(String(init.body)), {
            subscriptionId: "7",
            errorCode: "Contract#8",
            keeperPublicKey: KEEPER,
        });
        assert.doesNotMatch(
            String(init.body),
            /stack|simulation|HostError|S[A-Z2-7]{55}/,
            "no message, stack or secret",
        );
    });

    it("a success resets the streak", async () => {
        const { alerter, web } = setup({ threshold: 2 });
        alerter.record(7n, { ok: false, error: paymentFailed });
        alerter.record(7n, { ok: true });
        assert.equal(alerter.streak(7n), 0);
        alerter.record(7n, { ok: false, error: paymentFailed });
        await alerter.flush();
        assert.equal(web.calls.length, 0);
    });

    it("streaks are per subscription", async () => {
        const { alerter, web } = setup({ threshold: 2 });
        alerter.record(1n, { ok: false, error: paymentFailed });
        alerter.record(2n, { ok: false, error: paymentFailed });
        await alerter.flush();
        assert.equal(web.calls.length, 0);
    });

    it("sends at most one alert per subscription per hour", async () => {
        const { alerter, web, advance } = setup({ threshold: 1 });
        alerter.record(7n, { ok: false, error: paymentFailed });
        advance(ALERT_MIN_INTERVAL_MS - 1);
        alerter.record(7n, { ok: false, error: paymentFailed });
        alerter.record(8n, { ok: false, error: paymentFailed });
        await alerter.flush();
        assert.deepEqual(
            web.calls.map((c) => JSON.parse(String(c.init.body)).subscriptionId),
            ["7", "8"],
            "7 suppressed within the hour, 8 is separate",
        );
        advance(1);
        alerter.record(7n, { ok: false, error: paymentFailed });
        await alerter.flush();
        assert.equal(web.calls.length, 3, "7 alerts again after an hour");
    });

    it("never blocks: record returns while the webhook hangs, and the request times out", async () => {
        const { alerter, log, web } = setup({
            threshold: 1,
            timeoutMs: 50,
            respond: ({ init }) =>
                new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))),
        });
        const started = Date.now();
        alerter.record(7n, { ok: false, error: paymentFailed });
        assert.ok(Date.now() - started < 20, "record returned without waiting for the webhook");
        assert.equal(web.calls.length, 1);
        await alerter.flush();
        const warn = log.lines.find((l) => l.msg === "failure alert could not be sent")!;
        assert.equal(warn.fields["reason"], "TimeoutError");
    });

    it("uses a 5 second timeout by default", async () => {
        mock.timers.enable({ apis: ["setTimeout"] });
        try {
            let signal: AbortSignal | undefined;
            const alerter = new FailureAlerter({ url: new URL(SECRET_URL), threshold: 1 }, KEEPER, recorder(), {
                fetch: ((_url: URL | string, init: RequestInit = {}) => {
                    signal = init.signal ?? undefined;
                    return new Promise<Response>(() => undefined); // hangs forever
                }) as typeof fetch,
            });
            alerter.record(7n, { ok: false, error: paymentFailed });
            mock.timers.tick(4_999);
            assert.equal(signal!.aborted, false, "still waiting at 4.999 s");
            mock.timers.tick(1);
            assert.equal(signal!.aborted, true, "aborted at 5 s");
            assert.equal((signal!.reason as Error).name, "TimeoutError");
        } finally {
            mock.timers.reset();
        }
    });

    it("never logs the full URL, even when the request fails or is rejected", async () => {
        const failing = setup({
            threshold: 1,
            respond: async () => {
                throw new TypeError(`fetch failed for ${SECRET_URL}`);
            },
        });
        failing.alerter.record(7n, { ok: false, error: paymentFailed });
        await failing.alerter.flush();

        const rejected = setup({ threshold: 1, respond: async () => new Response("no", { status: 403 }) });
        rejected.alerter.record(7n, { ok: false, error: paymentFailed });
        await rejected.alerter.flush();

        const sent = setup({ threshold: 1 });
        sent.alerter.record(7n, { ok: false, error: paymentFailed });
        await sent.alerter.flush();

        for (const { log } of [failing, rejected, sent]) {
            const text = JSON.stringify(log.lines);
            assert.ok(log.lines.length === 1);
            assert.doesNotMatch(text, /s3cr3t|services|key=abc/, text);
            assert.equal(log.lines[0]!.fields["host"], "hooks.example.com");
        }
        assert.equal(rejected.log.lines[0]!.fields["status"], 403);
    });
});

describe("tick reports each subscription's outcome", () => {
    it("failures (is_due or charge) and successes reach onOutcome; due-in-dry-run and not-checked don't", async () => {
        const chain: KeeperChain = {
            latestLedger: async () => 10,
            getEvents: async (): Promise<EventPage> => ({ events: [], latestLedger: 10 }),
            isDue: async (id) => {
                if (id === 1n) throw new Error("simulation of is_due failed: HostError: Error(Contract, #5)");
                return id !== 3n;
            },
            charge: async (id) => {
                if (id === 2n) throw new Error("simulation of charge failed: HostError: Error(Contract, #8)");
                return `tx-${id}`;
            },
        };
        const seen: [string, boolean, string?][] = [];
        const state = { ...emptyState(), cursor: 10, candidates: ["1", "2", "3", "4"] };
        await tick(chain, state, { maxChargesPerTick: 25, dryRun: false }, recorder(), {
            onOutcome: (id, o) =>
                void seen.push(o.ok ? [id.toString(), true] : [id.toString(), false, alertErrorCode(o.error)]),
        });
        assert.deepEqual(seen, [
            ["1", false, "Contract#5"],
            ["2", false, "Contract#8"],
            ["3", true],
            ["4", true],
        ]);
    });

    it("an alerter wired into tick alerts after the threshold of failing ticks", async () => {
        const { alerter, web } = setup({ threshold: 3 });
        const chain: KeeperChain = {
            latestLedger: async () => 10,
            getEvents: async () => ({ events: [], latestLedger: 10 }),
            isDue: async () => true,
            charge: async () => {
                throw new Error("sendTransaction for charge returned TRY_AGAIN_LATER");
            },
        };
        const state = { ...emptyState(), cursor: 10, candidates: ["9"] };
        for (let i = 0; i < 3; i++) {
            await tick(chain, state, { maxChargesPerTick: 25, dryRun: false, rpcMaxAttempts: 1 }, recorder(), {
                onOutcome: alerter.record,
            });
        }
        await alerter.flush();
        assert.equal(web.calls.length, 1);
        assert.deepEqual(JSON.parse(String(web.calls[0]!.init.body)), {
            subscriptionId: "9",
            errorCode: "TRY_AGAIN_LATER",
            keeperPublicKey: KEEPER,
        });
    });
});
