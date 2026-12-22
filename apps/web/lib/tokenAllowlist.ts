import {
  Contract,
  rpc,
  TransactionBuilder,
  Networks,
  Account,
  scValToNative,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import { isValidContractAddress } from "./stellarAddress";

export type AllowlistResult =
  | { status: "allowed" }
  | { status: "not-allowed" }
  | { status: "invalid-address" }
  | { status: "error"; message: string };

/**
 * Simulates `is_token_allowed(token)` on the Standing Order contract via RPC.
 * No key is required and nothing is signed — this is a read-only simulation.
 */
export async function checkTokenAllowed(
  rpcUrl: string,
  networkPassphrase: string,
  contractId: string,
  tokenAddress: string,
): Promise<AllowlistResult> {
  if (!isValidContractAddress(tokenAddress)) {
    return { status: "invalid-address" };
  }

  try {
    const server = new rpc.Server(rpcUrl);
    const contract = new Contract(contractId);
    // A throwaway source account is fine: simulation never touches real sequence numbers or funds.
    const source = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
    const tx = new TransactionBuilder(source, {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(
        contract.call("is_token_allowed", nativeToScVal(tokenAddress, { type: "address" })),
      )
      .setTimeout(30)
      .build();

    const simulated = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulated)) {
      return { status: "error", message: simulated.error };
    }
    const resultValue = simulated.result?.retval;
    if (!resultValue) {
      return { status: "error", message: "No simulation result returned" };
    }
    const allowed = scValToNative(resultValue);
    return allowed ? { status: "allowed" } : { status: "not-allowed" };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : "Unknown error" };
  }
}

export const DEFAULT_NETWORK_PASSPHRASE = Networks.TESTNET;
