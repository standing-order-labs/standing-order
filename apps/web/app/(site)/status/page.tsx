import { getSiteConfig } from "../../../lib/config";

export const metadata = { title: "Network status" };

export const revalidate = 30;

interface RpcHealth {
  status?: string;
  latestLedger?: number;
  sequence?: number;
}

interface StatusResult {
  network: string;
  rpcUrl: string;
  checkedAt: string;
  health: "ok" | "error";
  latestLedger: number | null;
  message: string | null;
}

function rpcUrlForNetwork(network: string): string {
  const custom = process.env.NEXT_PUBLIC_RPC_URL?.trim();
  if (custom) return custom;
  return network === "mainnet"
    ? "https://mainnet.sorobanrpc.com"
    : "https://soroban-testnet.stellar.org";
}

async function rpcCall(rpcUrl: string, method: string, timeoutMs: number): Promise<RpcHealth> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`RPC responded with ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.error.message ?? "RPC error");
    return json.result as RpcHealth;
  } finally {
    clearTimeout(timer);
  }
}

async function getStatus(): Promise<StatusResult> {
  const config = getSiteConfig();
  const rpcUrl = rpcUrlForNetwork(config.network);
  const checkedAt = new Date().toISOString();

  try {
    const [health, ledger] = await Promise.all([
      rpcCall(rpcUrl, "getHealth", 5000),
      rpcCall(rpcUrl, "getLatestLedger", 5000),
    ]);
    return {
      network: config.network,
      rpcUrl,
      checkedAt,
      health: health.status === "healthy" ? "ok" : "error",
      latestLedger: ledger.sequence ?? health.latestLedger ?? null,
      message: null,
    };
  } catch (error) {
    return {
      network: config.network,
      rpcUrl,
      checkedAt,
      health: "error",
      latestLedger: null,
      message: error instanceof Error ? error.message : "Unable to reach the RPC endpoint.",
    };
  }
}

export default async function StatusPage() {
  const status = await getStatus();
  const ok = status.health === "ok";

  return (
    <main style={{ padding: "48px", fontFamily: "sans-serif", maxWidth: 640 }}>
      <h1>Network status</h1>
      <p style={{ color: ok ? "#1a7f37" : "#b42318", fontWeight: 600 }}>
        {ok ? "Operational" : "Degraded"}
      </p>
      <dl>
        <dt>Network</dt>
        <dd>{status.network}</dd>
        <dt>RPC endpoint</dt>
        <dd>{status.rpcUrl}</dd>
        <dt>Latest ledger</dt>
        <dd>{status.latestLedger ?? "unavailable"}</dd>
        <dt>Checked at</dt>
        <dd>{status.checkedAt}</dd>
      </dl>
      {status.message ? (
        <p role="alert" style={{ color: "#b42318" }}>
          {status.message}
        </p>
      ) : null}
    </main>
  );
}
