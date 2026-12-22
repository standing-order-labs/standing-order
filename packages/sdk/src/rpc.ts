// Minimal Soroban RPC JSON-RPC client helpers used by the SDK.

export interface RpcClientOptions {
  url: string;
  fetchImpl?: typeof fetch;
}

export interface JsonRpcResponse<T> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: { code: number; message: string };
}

let nextId = 1;

export class RpcClient {
  private readonly url: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: RpcClientOptions) {
    this.url = opts.url;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async call<T>(method: string, params: unknown = {}): Promise<T> {
    const body = {
      jsonrpc: "2.0" as const,
      id: nextId++,
      method,
      params,
    };
    const res = await this.fetchImpl(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`RPC HTTP error ${res.status}`);
    }
    const json = (await res.json()) as JsonRpcResponse<T>;
    if (json.error) {
      throw new Error(`RPC error ${json.error.code}: ${json.error.message}`);
    }
    if (json.result === undefined) {
      throw new Error("RPC response missing result");
    }
    return json.result;
  }

  async getLatestLedger(): Promise<{ sequence: number }> {
    return this.call("getLatestLedger");
  }

  async getHealth(): Promise<{ status: string }> {
    return this.call("getHealth");
  }

  async getAccount(accountId: string): Promise<{ id: string; sequence: string }> {
    return this.call("getAccount", { account_id: accountId });
  }
}
