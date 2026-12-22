export const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
export const DEFAULT_NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";

export interface NetworkConfig {
  rpcUrl: string;
  networkPassphrase: string;
}

export interface SiteConfig extends NetworkConfig {
  contractId: string | null;
  network: string;
  explorerBase: string;
  repoUrl: string;
  /** Soroban RPC endpoint used for read-only contract calls (e.g. the plan viewer). */
  rpcUrl: string;
  /** Network passphrase matching `rpcUrl`'s network. */
  networkPassphrase: string;
}

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Used when NEXT_PUBLIC_NETWORK_PASSPHRASE is unset. */
const NETWORK_PASSPHRASES: Record<string, string> = {
  testnet: "Test SDF Network ; September 2015",
  futurenet: "Test SDF Future Network ; October 2022",
  mainnet: "Public Global Stellar Network ; September 2015",
};

/**
 * Validates the raw network settings and fills in testnet defaults.
 *
 * Pure: it reads nothing from the environment, so it can be unit tested.
 * Throws an Error naming the variable when a value is unusable, so a bad
 * deployment fails at build time instead of at the first RPC call.
 */
export function parseNetworkConfig(raw: {
  rpcUrl?: string;
  networkPassphrase?: string;
}): NetworkConfig {
  const rpcUrl = clean(raw.rpcUrl) ?? DEFAULT_RPC_URL;

  let parsed: URL;
  try {
    parsed = new URL(rpcUrl);
  } catch {
    throw new Error(`NEXT_PUBLIC_RPC_URL must be an absolute http(s) URL, got "${rpcUrl}"`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`NEXT_PUBLIC_RPC_URL must use http or https, got "${parsed.protocol}"`);
  }
  if (parsed.username || parsed.password) {
    // NEXT_PUBLIC_* values ship in the browser bundle, so never echo credentials back.
    throw new Error("NEXT_PUBLIC_RPC_URL must not contain a username or password");
  }

  return {
    rpcUrl,
    networkPassphrase: clean(raw.networkPassphrase) ?? DEFAULT_NETWORK_PASSPHRASE,
  };
}

export function getSiteConfig(): SiteConfig {
  const network = clean(process.env.NEXT_PUBLIC_NETWORK) ?? "testnet";
  // Each NEXT_PUBLIC_* variable is read by its full name so Next.js can inline it.
  const { rpcUrl, networkPassphrase } = parseNetworkConfig({
    rpcUrl: process.env.NEXT_PUBLIC_RPC_URL,
    networkPassphrase:
      clean(process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE) ?? NETWORK_PASSPHRASES[network],
  });
  return {
    contractId: clean(process.env.NEXT_PUBLIC_CONTRACT_ID),
    network,
    explorerBase:
      clean(process.env.NEXT_PUBLIC_EXPLORER_BASE) ?? `https://stellar.expert/explorer/${network}`,
    repoUrl: "https://github.com/standing-order-labs/standing-order",
    rpcUrl,
    networkPassphrase,
  };
}

export function contractUrl(config: SiteConfig): string | null {
  return config.contractId ? `${config.explorerBase}/contract/${config.contractId}` : null;
}
