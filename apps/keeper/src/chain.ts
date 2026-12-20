import {
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { Config } from "./config.js";
import { sleep } from "./util.js";

/** Contract events the keeper cares about, as emitted by subscription-manager. */
export type KeeperEventName =
  | "subscribed"
  | "cancelled"
  | "plan_deactivated"
  | "charged";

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
}

const EVENT_NAMES: KeeperEventName[] = [
  "subscribed",
  "cancelled",
  "plan_deactivated",
  "charged",
];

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

function toKeeperEvent(
  eventId: string,
  ledger: number,
  topics: xdr.ScVal[],
): KeeperEvent | null {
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
  private readonly server: rpc.Server;
  private readonly keypair: Keypair;
  private readonly contract: Contract;
  private readonly networkPassphrase: string;
  private readonly contractId: string;

  constructor(cfg: Config) {
    this.server = new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith("http://") });
    this.keypair = Keypair.fromSecret(cfg.keeperSecret);
    this.contract = new Contract(cfg.contractId);
    this.contractId = cfg.contractId;
    this.networkPassphrase = cfg.networkPassphrase;
  }

  get publicKey(): string {
    return this.keypair.publicKey();
  }

  private async buildTx(method: string, args: xdr.ScVal[]) {
    const account = await this.server.getAccount(this.keypair.publicKey());
    return new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();
  }

  private async read<T>(method: string, args: xdr.ScVal[] = []): Promise<T> {
    const tx = await this.buildTx(method, args);
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`simulation of ${method} failed: ${sim.error}`);
    }
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
      throw new Error(`simulation of ${method} returned no result`);
    }
    return scValToNative(sim.result.retval) as T;
  }

  private async write(method: string, args: xdr.ScVal[]): Promise<string> {
    const tx = await this.buildTx(method, args);
    const prepared = await this.server.prepareTransaction(tx);
    prepared.sign(this.keypair);
    const sent = await this.server.sendTransaction(prepared);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      throw new Error(`sendTransaction for ${method} returned ${sent.status}`);
    }
    await this.waitForTx(sent.hash);
    return sent.hash;
  }

  private async waitForTx(hash: string): Promise<void> {
    for (let attempt = 0; attempt < 30; attempt++) {
      const res = await this.server.getTransaction(hash);
      if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return;
      }
      if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new Error(`transaction ${hash} failed on-chain`);
      }
      await sleep(1000);
    }
    throw new Error(`transaction ${hash} was not confirmed in time`);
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
}
