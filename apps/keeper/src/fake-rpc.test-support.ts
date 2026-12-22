// Fake Soroban RPC server for StellarChain unit tests (#171, #172). It is
// passed to `new StellarChain(cfg, { server })`, so no test opens a socket.
import { Account, Keypair, Networks, SorobanDataBuilder, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";

import type { ChainRpc } from "./chain.js";
import type { Config } from "./config.js";

export const CONTRACT_ID = "CCV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XK5LVOV2XMCW";

export function chainConfig(keeper: Keypair = Keypair.random()): Config {
    return {
        rpcUrl: "http://127.0.0.1:9/never-called",
        networkPassphrase: Networks.TESTNET,
        contractId: CONTRACT_ID,
        contractIds: [CONTRACT_ID],
        perContractState: false,
        keeperSecret: keeper.secret(),
        pollIntervalMs: 60_000,
        maxChargesPerTick: 25,
        shutdownGraceSeconds: 30,
        dryRun: false,
        healthHost: "127.0.0.1",
        healthPort: 0,
        rpcMaxAttempts: 1,
        rpcRetryBaseDelayMs: 1,
        rpcRetryMaxDelayMs: 1,
        minBalanceXlm: 5,
        logLevel: "info",
        pollJitterPercent: 0,
        failureThreshold: 3,
        outcomeLogSign: false,
        feeStroops: 100,
        txTimeoutSeconds: 30,
    };
}

type SimResponse = rpc.Api.SimulateTransactionResponse;

/** A successful simulation whose result is `retval`. */
export function simSuccess(retval: xdr.ScVal = xdr.ScVal.scvVoid(), minResourceFee = "4321"): SimResponse {
    return {
        _parsed: true,
        id: "sim",
        latestLedger: 100,
        events: [],
        transactionData: new SorobanDataBuilder().setResourceFee(BigInt(minResourceFee)),
        minResourceFee,
        result: { auth: [], retval },
    } as unknown as SimResponse;
}

/** A failed simulation, shaped like Soroban RPC's error text. */
export function simError(error: string): SimResponse {
    return { _parsed: true, id: "sim", latestLedger: 100, events: [], error } as unknown as SimResponse;
}

/** `TransactionResult` XDR with fee 100 and the given result code (e.g. -5 = txBadSeq). */
export function txResult(code: number): xdr.TransactionResult {
    const buf = Buffer.alloc(16);
    buf.writeBigInt64BE(100n, 0);
    buf.writeInt32BE(code, 8);
    buf.writeInt32BE(0, 12);
    return xdr.TransactionResult.fromXDR(buf);
}

export class FakeRpc {
    readonly account: Account;
    simulateResponses: SimResponse[] = [];
    sendResponses: Partial<rpc.Api.SendTransactionResponse>[] = [];
    getTransactionStatuses: rpc.Api.GetTransactionStatus[] = [];

    readonly calls: string[] = [];
    readonly simulated: Transaction[] = [];
    readonly sent: Transaction[] = [];

    constructor(publicKey: string) {
        this.account = new Account(publicKey, "100");
    }

    /** Typed as the RPC client StellarChain expects. */
    get server(): ChainRpc {
        return this as unknown as ChainRpc;
    }

    async getAccount(): Promise<Account> {
        this.calls.push("getAccount");
        return new Account(this.account.accountId(), this.account.sequenceNumber());
    }

    async simulateTransaction(tx: Transaction): Promise<SimResponse> {
        this.calls.push("simulateTransaction");
        this.simulated.push(tx);
        const next = this.simulateResponses.shift();
        if (!next) throw new Error("FakeRpc: unexpected simulateTransaction");
        return next;
    }

    async sendTransaction(tx: Transaction): Promise<rpc.Api.SendTransactionResponse> {
        this.calls.push("sendTransaction");
        this.sent.push(tx);
        const next = this.sendResponses.shift() ?? { status: "PENDING" };
        return {
            hash: Buffer.from(tx.hash()).toString("hex"),
            latestLedger: 100,
            latestLedgerCloseTime: 0,
            ...next,
        } as rpc.Api.SendTransactionResponse;
    }

    async getTransaction(): Promise<rpc.Api.GetTransactionResponse> {
        this.calls.push("getTransaction");
        const status = this.getTransactionStatuses.shift() ?? rpc.Api.GetTransactionStatus.NOT_FOUND;
        return { status } as rpc.Api.GetTransactionResponse;
    }

    async getLatestLedger(): Promise<rpc.Api.GetLatestLedgerResponse> {
        this.calls.push("getLatestLedger");
        return { id: "x", sequence: 100, protocolVersion: 22 } as unknown as rpc.Api.GetLatestLedgerResponse;
    }

    async getEvents(): Promise<rpc.Api.GetEventsResponse> {
        this.calls.push("getEvents");
        return { events: [], latestLedger: 100, cursor: "" } as unknown as rpc.Api.GetEventsResponse;
    }
}
