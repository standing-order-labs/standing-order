export interface SiteConfig {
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

const NETWORK_PASSPHRASES: Record<string, string> = {
  testnet: "Test SDF Network ; September 2015",
  futurenet: "Test SDF Future Network ; October 2022",
  mainnet: "Public Global Stellar Network ; September 2015",
};

export function getSiteConfig(): SiteConfig {
  const network = clean(process.env.NEXT_PUBLIC_NETWORK) ?? "testnet";
  return {
    contractId: clean(process.env.NEXT_PUBLIC_CONTRACT_ID),
    network,
    explorerBase:
      clean(process.env.NEXT_PUBLIC_EXPLORER_BASE) ?? `https://stellar.expert/explorer/${network}`,
    repoUrl: "https://github.com/standing-order-labs/standing-order",
    rpcUrl: clean(process.env.NEXT_PUBLIC_RPC_URL) ?? "https://soroban-testnet.stellar.org",
    networkPassphrase:
      clean(process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE) ??
      NETWORK_PASSPHRASES[network] ??
      NETWORK_PASSPHRASES.testnet,
  };
}

export function contractUrl(config: SiteConfig): string | null {
  return config.contractId ? `${config.explorerBase}/contract/${config.contractId}` : null;
}
