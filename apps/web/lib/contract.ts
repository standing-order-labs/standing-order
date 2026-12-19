import { Contract, Keypair, rpc, scValToNative, TransactionBuilder } from "@stellar/stellar-sdk";
import type { SiteConfig } from "./config";

export interface ContractChainInfo {
  version: number | null;
  admin: string | null;
  error: string | null;
}

/** A throwaway keypair used only as the simulation's source account. */
function simulationSource() {
  return Keypair.random();
}

async function simulateRead(config: SiteConfig, method: string): Promise<unknown> {
  if (!config.contractId) {
    throw new Error("No contract configured");
  }
  const server = new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith("http://") });
  const source = simulationSource();
  const account = new (await import("@stellar/stellar-sdk")).Account(source.publicKey(), "0");
  const contract = new Contract(config.contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(contract.call(method))
    .setTimeout(30)
    .build();
  const simulated = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(simulated)) {
    throw new Error(simulated.error);
  }
  if (!simulated.result) {
    throw new Error("No result returned from simulation");
  }
  return scValToNative(simulated.result.retval);
}

/**
 * Reads the deployed contract's version and admin address directly from the
 * chain via Soroban RPC simulation. Failures (no contract configured, RPC
 * unreachable, etc.) are surfaced as a message instead of throwing, so the
 * page always renders.
 */
export async function getContractChainInfo(config: SiteConfig): Promise<ContractChainInfo> {
  try {
    const [version, admin] = await Promise.all([
      simulateRead(config, "version"),
      simulateRead(config, "get_admin"),
    ]);
    return {
      version: typeof version === "number" ? version : Number(version),
      admin: admin ? String(admin) : null,
      error: null,
    };
  } catch (err) {
    return {
      version: null,
      admin: null,
      error: err instanceof Error ? err.message : "Failed to read contract state from the chain",
    };
  }
}
