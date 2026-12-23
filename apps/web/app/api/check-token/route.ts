import { NextResponse } from "next/server";
import { checkTokenAllowed, DEFAULT_NETWORK_PASSPHRASE } from "../../../lib/tokenAllowlist";
import { getSiteConfig } from "../../../lib/config";

export async function POST(request: Request) {
  const { token } = (await request.json().catch(() => ({}))) as { token?: string };
  if (!token || typeof token !== "string") {
    return NextResponse.json({ status: "invalid-address" }, { status: 400 });
  }

  const config = getSiteConfig();
  if (!config.contractId) {
    return NextResponse.json(
      { status: "error", message: "NEXT_PUBLIC_CONTRACT_ID is not configured" },
      { status: 503 },
    );
  }

  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL?.trim() || "https://soroban-testnet.stellar.org";
  const result = await checkTokenAllowed(rpcUrl, DEFAULT_NETWORK_PASSPHRASE, config.contractId, token);
  return NextResponse.json(result);
}
