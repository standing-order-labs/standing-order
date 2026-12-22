// Hand-written entry point for @standing-order/sdk. Everything contract-specific
// comes from ./generated/index.ts, which scripts/generate-bindings.sh rewrites;
// keep additions in this file so regenerating never loses them.
import { Client, networks } from "./generated/index.js";
import { basicNodeSigner } from "@stellar/stellar-sdk/contract";
import { Keypair } from "@stellar/stellar-sdk";

export * from "./generated/index.js";

/** Public Soroban RPC endpoint for testnet. */
export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";

/** Network passphrase and contract id the bindings were generated against. */
export const TESTNET = networks.testnet;

export interface TestnetClientOptions {
  /** Signs transactions as this account. Server-side only: never ship a secret key to a browser. */
  keypair: Keypair;
  /** Overrides the contract id embedded at generation time. */
  contractId?: string;
  /** Overrides the RPC endpoint (default {@link TESTNET_RPC_URL}). */
  rpcUrl?: string;
}

/**
 * A {@link Client} for the testnet deployment that signs as `keypair`.
 * Browser apps should construct `Client` directly with a wallet's
 * `signTransaction` instead.
 */
export function testnetClient({ keypair, contractId, rpcUrl }: TestnetClientOptions): Client {
  const { signTransaction, signAuthEntry } = basicNodeSigner(keypair, TESTNET.networkPassphrase);
  return new Client({
    contractId: contractId ?? TESTNET.contractId,
    networkPassphrase: TESTNET.networkPassphrase,
    rpcUrl: rpcUrl ?? TESTNET_RPC_URL,
    publicKey: keypair.publicKey(),
    signTransaction,
    signAuthEntry,
  });
}

export * from "./errors.js";
export * from "./subscribe.js";
export * from "./client.js";
export { RpcClient } from "./rpc.js";
export type { RpcClientOptions, JsonRpcResponse } from "./rpc.js";
