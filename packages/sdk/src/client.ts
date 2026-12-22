// Small read-only client over the generated bindings, returning plain values
// (string ids, numeric timestamps) that are easy to render in a UI.
import { Client, networks } from "./generated/index.js";

const NETWORK_PASSPHRASES: Record<string, string> = {
  testnet: networks.testnet.networkPassphrase,
  mainnet: "Public Global Stellar Network ; September 2015",
};

export interface StandingOrderClientOptions {
  rpcUrl: string;
  contractId: string;
  /** `testnet` (default), `mainnet`, or a full network passphrase. */
  network?: string;
}

export interface PlanSummary {
  id: string;
  /** Amount per period in the token's smallest unit. */
  amount: string;
  /** Contract address of the payment token. */
  asset: string;
  intervalSeconds: number;
  recipient: string;
  active: boolean;
}

export interface SubscriptionSummary {
  id: string;
  planId: string;
  subscriber: string;
  active: boolean;
  /** Unix time in seconds from which the next charge may be pulled. */
  nextChargeAt: number;
}

/**
 * Minimal read-only client used to fetch Standing Order contract state. Reads
 * are simulated, so nothing is signed or submitted. Wallet connection and
 * transaction signing are out of scope for this class; use `Client` for those.
 */
export class StandingOrderClient {
  readonly rpcUrl: string;
  readonly contractId: string;
  readonly network: string;
  private readonly client: Client;

  constructor(options: StandingOrderClientOptions) {
    this.rpcUrl = options.rpcUrl;
    this.contractId = options.contractId;
    this.network = options.network ?? "testnet";
    this.client = new Client({
      contractId: this.contractId,
      rpcUrl: this.rpcUrl,
      networkPassphrase: NETWORK_PASSPHRASES[this.network] ?? this.network,
      allowHttp: this.rpcUrl.startsWith("http://"),
    });
  }

  async getPlan(planId: string): Promise<PlanSummary> {
    const tx = await this.client.get_plan({ plan_id: BigInt(planId) });
    const plan = tx.result.unwrap();
    return {
      id: planId,
      amount: plan.amount.toString(),
      asset: plan.token,
      intervalSeconds: Number(plan.period),
      recipient: plan.merchant,
      active: plan.active,
    };
  }

  async getSubscription(subscriptionId: string): Promise<SubscriptionSummary> {
    const tx = await this.client.get_subscription({ sub_id: BigInt(subscriptionId) });
    const sub = tx.result.unwrap();
    return {
      id: subscriptionId,
      planId: sub.plan_id.toString(),
      subscriber: sub.subscriber,
      active: sub.status.tag === "Active",
      nextChargeAt: Number(sub.next_charge),
    };
  }
}
