// Shared setup for the example scripts. Configuration comes only from
// environment variables; secret keys are never printed.
import { Keypair, testnetClient, toNamedError } from "../dist/index.js";

export function required(name, hint) {
  const value = process.env[name];
  if (!value) {
    console.error(`Set ${name}${hint ? ` (${hint})` : ""}.`);
    process.exit(1);
  }
  return value;
}

export function keypairFromEnv(name) {
  return Keypair.fromSecret(required(name, "a funded testnet secret key, S..."));
}

export function bigintFromEnv(name) {
  return BigInt(required(name, "an integer"));
}

/** A testnet client signing as `keypair`; CONTRACT_ID and RPC_URL override the defaults. */
export function clientFor(keypair) {
  return testnetClient({
    keypair,
    contractId: process.env.CONTRACT_ID || undefined,
    rpcUrl: process.env.RPC_URL || undefined,
  });
}

/** Run `main`, printing contract failures by name instead of a stack trace. */
export function run(main) {
  main().catch((err) => {
    const named = toNamedError(err);
    console.error(named === err ? err : `contract error: ${named.errorName} (#${named.code})`);
    process.exit(1);
  });
}
