import { getAddress, isConnected, requestAccess } from "@stellar/freighter-api";

export interface WalletConnection {
  address: string;
}

/**
 * `@stellar/freighter-api`'s functions resolve even when the extension is
 * missing or the user has no account unlocked; they report that through an
 * `error` field on the result rather than throwing, so every call here is
 * checked for one instead of relying on a caught exception.
 */
export async function isFreighterInstalled(): Promise<boolean> {
  try {
    const result = await isConnected();
    return result.isConnected && !result.error;
  } catch {
    return false;
  }
}

/** Returns the already-authorized address, or `null` if the user has not granted access yet. */
export async function getAuthorizedAddress(): Promise<string | null> {
  try {
    const result = await getAddress();
    if (result.error || !result.address) {
      return null;
    }
    return result.address;
  } catch {
    return null;
  }
}

/** Prompts the user (if needed) and returns the connected address. Throws with a readable message on failure. */
export async function connectFreighter(): Promise<WalletConnection> {
  const installed = await isFreighterInstalled();
  if (!installed) {
    throw new Error("Freighter is not installed or not reachable in this browser.");
  }
  const result = await requestAccess();
  if (result.error || !result.address) {
    throw new Error(result.error?.message ?? "Freighter did not return an address.");
  }
  return { address: result.address };
}

/** Shortens a Stellar address for display: `GABC...WXYZ`. */
export function formatAddress(address: string): string {
  if (address.length <= 12) {
    return address;
  }
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}
