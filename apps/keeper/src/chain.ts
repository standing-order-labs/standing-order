import { Contract, Keypair, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import type { Config } from "./config.js";
import { firstLine, parseSimulationError } from "./contract-errors.js";
import { sleep } from "./util.js";

const TRANSIENT_NETWORK_CODES = new Set([
    "ECONNRESET",
    "ECONNREFUSED",
    "ECONNABORTED",
    "ETIMEDOUT",
    "ESOCKETTIMEDOUT",
    "ENOTFOUND",
    "EAI_AGAIN",
    "EPIPE",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
    "UND_ERR_SOCKET",
    "ABORT_ERR",
]);

const TRANSIENT_MESSAGE_PATTERNS = [
    /\bfetch failed\b/i,
    /\bnetwork error\b/i,
    /\bsocket hang up\b/i,
    /\btimed out\b/i,
    /\btimeout\b/i,
    /\beconnreset\b/i,
    /\beconnrefused\b/i,
    /\betimedout\b/i,
    /\btry_again_later\b/i,
    /\brate limit\b/i,
    /\btoo many requests\b/i,
    /\bservice unavailable\b/i,
    /\bbad gateway\b/i,
    /\bgateway timeout\b/i,
    /\btemporarily unavailable\b/i,
];

/** Base RPC error carrying explicit transient vs permanent retry classification. */
export class RpcError extends Error {
    readonly transient: boolean;

    constructor(message: string, transient: boolean, options?: ErrorOptions) {
        super(message, options);
        this.name = transient ? "TransientRpcError" : "PermanentRpcError";
        this.transient = transient;
    }
}

/** Temporary RPC/network failure that is safe to retry with backoff. */
export class TransientRpcError extends RpcError {
    constructor(message: string, options?: ErrorOptions) {
        super(message, true, options);
    }
}

/** Non-retryable RPC, simulation, or contract execution failure. */
export class PermanentRpcError extends RpcError {
    constructor(message: string, options?: ErrorOptions) {
        super(message, false, options);
    }
}

function extractHttpStatus(err: Record<string, unknown>): number | undefined {
    for (const candidate of [err.status, err.statusCode]) {
        if (typeof candidate === "number") {
            return candidate;
        }
    }
    if (typeof err.response === "object" && err.response !== null) {
        const responseStatus = (err.response as Record<string, unknown>).status;
        if (typeof responseStatus === "number") {
            return responseStatus;
        }
    }
    return undefined;
}

/**
 * Classify whether an error from an RPC call is transient (retryable) or permanent.
 * Unknown errors fail closed as permanent so we never retry indefinitely on logic bugs.
 */
export function isTransientRpcError(err: unknown, seen = new Set<unknown>()): boolean {
    if (err === null || err === undefined) {
        return false;
    }
    if (typeof err === "string") {
        return TRANSIENT_MESSAGE_PATTERNS.some((pattern) => pattern.test(err));
    }
    if (typeof err !== "object" || seen.has(err)) {
        return false;
    }
    seen.add(err);

    if (err instanceof RpcError) {
        return err.transient;
    }

    const record = err as Record<string, unknown>;
    if (typeof record.transient === "boolean") {
        return record.transient;
    }

    const status = extractHttpStatus(record);
    if (status !== undefined) {
        return status === 408 || status === 425 || status === 429 || (status >= 500 && status < 600);
    }

    if (typeof record.code === "number") {
        return record.code === -32603 || (record.code <= -32000 && record.code >= -32099);
    }
    if (typeof record.code === "string" && TRANSIENT_NETWORK_CODES.has(record.code)) {
        return true;
    }

    if (err instanceof Error) {
        if (err.name === "AbortError" || err.name === "TimeoutError") {
            return true;
        }
        if (TRANSIENT_MESSAGE_PATTERNS.some((pattern) => pattern.test(err.message))) {
            return true;
        }
    }

    if (record.cause !== undefined && isTransientRpcError(record.cause, seen)) {
        return true;
    }
    if (Array.isArray(record.errors)) {
        return record.errors.some((nested) => isTransientRpcError(nested, seen));
    }

    return false;
}

/** Contract events the keeper cares about, as emitted by subscription-manager. */
export type KeeperEventName = "subscribed" | "cancelled" | "plan_deactivated" | "charged";

/** A normalized, indexer-facing view of a contract event. */
export interface KeeperEvent {
    /** Stable dedupe key: `${txHash}:${eventIndex}`. */
    id: string;
    /** Ledger that included the event. */
    ledger: number;
    /** Fixed lower-snake-case event name (topic 0). */
    name: KeeperEventName;
    /** Subscription id, present for subscribed/cancelled/charged. */
    subId?: bigint;
    /** Plan id, present for subscribed/plan_deactivated. */
    planId?: bigint;
    /** Raw topics as strings (already decoded), for logging/recovery. */
    topics: string[];
}

export interface EventPage {
    events: KeeperEvent[];
    /** Latest ledger known to the RPC at the time of the query. */
    latestLedger: number;
}

/** The subset of chain access the keeper loop needs. Easy to fake in tests. */
export interface KeeperChain {
    /** Latest ledger visible to the RPC (used to seed/cap the cursor). */
    latestLedger(): Promise<number>;
    /** Fetch contract events in `[fromLedger, toLedger]` for known topics. */
    getEvents(fromLedger: number, toLedger: number): Promise<EventPage>;
    isDue(subId: bigint): Promise<boolean>;
    charge(subId: bigint): Promise<string>;
    /**
     * Simulates `charge` exactly as a real charge would, without signing or
     * sending anything. Used by dry-run mode; optional so simple fakes can omit it.
     */
    simulateCharge?(subId: bigint): Promise<ChargeSimulation>;
}

/** Expected outcome of a charge, from simulating it. */
export type ChargeSimulation =
    | { ok: true; /** Resource fee the simulation asked for, in stroops. */ minResourceFee: string }
    | {
          ok: false;
          /** First line of the simulation error (no diagnostic event log). */
          error: string;
          /** e.g. `"Contract#8"`, when the error carries a code. */
          code?: string;
          /** Contract error name for `code`, e.g. `"PaymentFailed"`. */
          name?: string;
      };

/** The RPC calls `StellarChain` makes. `rpc.Server` satisfies it; tests pass a fake. */
export type ChainRpc = Pick<
    rpc.Server,
    | "getAccount"
    | "getAccountEntry"
    | "getNetwork"
    | "simulateTransaction"
    | "sendTransaction"
    | "getTransaction"
    | "getLatestLedger"
    | "getEvents"
>;

export interface StellarChainOptions {
    /** RPC client to use instead of `new rpc.Server(cfg.rpcUrl)`. */
    server?: ChainRpc;
    /** How many times to poll `getTransaction` before giving up (default 30). */
    confirmAttempts?: number;
    /** Delay between polls (default: 1 second via `util.sleep`). */
    wait?: () => Promise<void>;
}

/** Error message for a failed simulation, with the contract error name when known. */
function simulationFailure(method: string, error: string): string {
    const parsed = parseSimulationError(error);
    const suffix = parsed?.name ? ` (${parsed.name})` : "";
    return `simulation of ${method} failed: ${firstLine(error)}${suffix}`;
}

const EVENT_NAMES: KeeperEventName[] = ["subscribed", "cancelled", "plan_deactivated", "charged"];

function decodeTopics(raw: xdr.ScVal[]): string[] {
    return raw.map((t) => {
        try {
            const native = scValToNative(t);
            return typeof native === "bigint" ? native.toString() : String(native);
        } catch {
            return "";
        }
    });
}

function toKeeperEvent(eventId: string, ledger: number, topics: xdr.ScVal[]): KeeperEvent | null {
    const decoded = decodeTopics(topics);
    const name = decoded[0] as KeeperEventName | undefined;
    if (!name || !EVENT_NAMES.includes(name)) {
        return null;
    }
    const ev: KeeperEvent = {
        id: eventId,
        ledger,
        name,
        topics: decoded,
    };
    if (name === "subscribed") {
        // topics: ["subscribed", sub_id, plan_id]
        if (decoded[1] !== undefined) ev.subId = BigInt(decoded[1]);
        if (decoded[2] !== undefined) ev.planId = BigInt(decoded[2]);
    } else if (name === "cancelled" || name === "charged") {
        // topics: [name, sub_id]
        if (decoded[1] !== undefined) ev.subId = BigInt(decoded[1]);
    } else if (name === "plan_deactivated") {
        // topics: ["plan_deactivated", plan_id]
        if (decoded[1] !== undefined) ev.planId = BigInt(decoded[1]);
    }
    return ev;
}

export class StellarChain implements KeeperChain {
    private readonly server: ChainRpc;
    private readonly keypair: Keypair;
    private readonly contract: Contract;
    private readonly networkPassphrase: string;
    private readonly contractId: string;
    private readonly feeStroops: string;
    private readonly txTimeoutSeconds: number;
    private readonly confirmAttempts: number;
    private readonly wait: () => Promise<void>;

    constructor(cfg: Config, opts: StellarChainOptions = {}) {
        this.server = opts.server ?? new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith("http://") });
        this.confirmAttempts = opts.confirmAttempts ?? 30;
        this.wait = opts.wait ?? (() => sleep(1000));
        this.keypair = Keypair.fromSecret(cfg.keeperSecret);
        this.contract = new Contract(cfg.contractId);
        this.contractId = cfg.contractId;
        this.networkPassphrase = cfg.networkPassphrase;
        this.feeStroops = String(cfg.feeStroops);
        this.txTimeoutSeconds = cfg.txTimeoutSeconds;
    }

    get publicKey(): string {
        return this.keypair.publicKey();
    }

    private async buildTx(method: string, args: xdr.ScVal[]) {
        const account = await this.server.getAccount(this.keypair.publicKey());
        return new TransactionBuilder(account, {
            fee: this.feeStroops,
            networkPassphrase: this.networkPassphrase,
        })
            .addOperation(this.contract.call(method, ...args))
            .setTimeout(this.txTimeoutSeconds)
            .build();
    }

    private async read<T>(method: string, args: xdr.ScVal[] = []): Promise<T> {
        const tx = await this.buildTx(method, args);
        const sim = await this.server.simulateTransaction(tx);
        if (rpc.Api.isSimulationError(sim)) {
            throw new PermanentRpcError(simulationFailure(method, sim.error));
        }
        if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
            throw new PermanentRpcError(`simulation of ${method} returned no result`);
        }
        return scValToNative(sim.result.retval) as T;
    }

    private async write(method: string, args: xdr.ScVal[]): Promise<string> {
        const tx = await this.buildTx(method, args);
        // Same as `server.prepareTransaction(tx)` (simulate, then assemble), split
        // so a failed simulation reports its contract error like `read` does.
        const sim = await this.server.simulateTransaction(tx);
        if (rpc.Api.isSimulationError(sim)) {
            throw new PermanentRpcError(simulationFailure(method, sim.error));
        }
        const prepared = rpc.assembleTransaction(tx, sim).build();
        prepared.sign(this.keypair);
        const sent = await this.server.sendTransaction(prepared);
        if (sent.status === "TRY_AGAIN_LATER") {
            throw new TransientRpcError(`sendTransaction for ${method} returned ${sent.status}`);
        }
        if (sent.status === "ERROR") {
            const code = sent.errorResult?.result.type;
            throw new PermanentRpcError(
                `sendTransaction for ${method} returned ${sent.status}${code ? ` (${code})` : ""}`,
            );
        }
        await this.waitForTx(sent.hash);
        return sent.hash;
    }

    private async waitForTx(hash: string): Promise<void> {
        for (let attempt = 0; attempt < this.confirmAttempts; attempt++) {
            const res = await this.server.getTransaction(hash);
            if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
                return;
            }
            if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
                throw new PermanentRpcError(`transaction ${hash} failed on-chain`);
            }
            await this.wait();
        }
        throw new TransientRpcError(`transaction ${hash} was not confirmed in time`);
    }

    /** The RPC's network passphrase, for the startup check (#157). */
    async getNetwork(): Promise<{ passphrase: string }> {
        const res = await this.server.getNetwork();
        return { passphrase: res.passphrase };
    }

    /** The account's native balance in stroops (#158). */
    async nativeBalanceStroops(account: string): Promise<bigint> {
        const entry = await this.server.getAccountEntry(account);
        return entry.balance;
    }

    async latestLedger(): Promise<number> {
        const res = await this.server.getLatestLedger();
        return res.sequence;
    }

    async getEvents(fromLedger: number, toLedger: number): Promise<EventPage> {
        if (toLedger < fromLedger) {
            return { events: [], latestLedger: await this.latestLedger() };
        }
        const filters: rpc.Api.EventFilter[] = [
            {
                type: "contract",
                contractIds: [this.contractId],
                topics: [[nativeToScVal("subscribed", { type: "symbol" }).toXDR("base64")]],
            },
        ];
        // Use separate filters per event name so we don't accidentally filter out
        // events without a shared topic structure.
        filters.length = 0;
        for (const name of EVENT_NAMES) {
            filters.push({
                type: "contract",
                contractIds: [this.contractId],
                topics: [[nativeToScVal(name, { type: "symbol" }).toXDR("base64")]],
            });
        }

        const out: KeeperEvent[] = [];
        let cursor: string | undefined;
        let latest = toLedger;
        // Paginate until the RPC stops returning a cursor. getEvents accepts
        // either { startLedger, endLedger } or { cursor } — never both — so the
        // request is built conditionally.
        for (;;) {
            const req: rpc.Server.GetEventsRequest = cursor
                ? { filters, cursor, limit: 200 }
                : { filters, startLedger: fromLedger, endLedger: toLedger, limit: 200 };
            const page = await this.server.getEvents(req);
            latest = page.latestLedger ?? latest;
            for (const raw of page.events) {
                const ev = toKeeperEvent(raw.id, raw.ledger, raw.topic as xdr.ScVal[]);
                if (ev) out.push(ev);
            }
            if (!page.cursor || page.events.length === 0) break;
            cursor = page.cursor;
        }
        // Deduplicate within the page (in case pagination overlaps).
        const seen = new Set<string>();
        const deduped = out.filter((e) => {
            if (seen.has(e.id)) return false;
            seen.add(e.id);
            return true;
        });
        return { events: deduped, latestLedger: latest };
    }

    async isDue(subId: bigint): Promise<boolean> {
        return this.read<boolean>("is_due", [nativeToScVal(subId, { type: "u64" })]);
    }

    async charge(subId: bigint): Promise<string> {
        return this.write("charge", [nativeToScVal(subId, { type: "u64" })]);
    }

    /**
     * Builds the same `charge` transaction `charge()` would and simulates it.
     * Nothing is signed or sent: the transaction never leaves this method.
     */
    async simulateCharge(subId: bigint): Promise<ChargeSimulation> {
        const tx = await this.buildTx("charge", [nativeToScVal(subId, { type: "u64" })]);
        const sim = await this.server.simulateTransaction(tx);
        if (rpc.Api.isSimulationError(sim)) {
            return { ok: false, error: firstLine(sim.error), ...parseSimulationError(sim.error) };
        }
        return { ok: true, minResourceFee: sim.minResourceFee };
    }
}
