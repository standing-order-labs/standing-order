export interface StandingOrderClientOptions {
  rpcUrl: string;
  contractId: string;
  network?: string;
}

export interface Plan {
  id: string;
  amount: string;
  asset: string;
  intervalSeconds: number;
  recipient: string;
}

export interface Subscription {
  id: string;
  planId: string;
  subscriber: string;
  active: boolean;
  nextChargeAt: number;
}

/**
 * Minimal read-only client over the Soroban RPC used to fetch Standing
 * Order contract state. Wallet connection and transaction signing are out
 * of scope for this package.
 */
export class StandingOrderClient {
  readonly rpcUrl: string;
  readonly contractId: string;
  readonly network: string;

  constructor(options: StandingOrderClientOptions) {
    this.rpcUrl = options.rpcUrl;
    this.contractId = options.contractId;
    this.network = options.network ?? "testnet";
  }

  private async call<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const res = await fetch(this.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (!res.ok) {
      throw new Error(`Soroban RPC request failed with status ${res.status}`);
    }
    const json = await res.json();
    if (json.error) {
      throw new Error(json.error.message ?? "Soroban RPC error");
    }
    return json.result as T;
  }

  async getPlan(planId: string): Promise<Plan> {
    return this.call<Plan>("getPlan", { contractId: this.contractId, planId });
  }

  async getSubscription(subscriptionId: string): Promise<Subscription> {
    return this.call<Subscription>("getSubscription", {
      contractId: this.contractId,
      subscriptionId,
    });
  }
}
