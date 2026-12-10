export interface SiteConfig {
  contractId: string | null;
  network: string;
  explorerBase: string;
  repoUrl: string;
}

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function getSiteConfig(): SiteConfig {
  const network = clean(process.env.NEXT_PUBLIC_NETWORK) ?? "testnet";
  return {
    contractId: clean(process.env.NEXT_PUBLIC_CONTRACT_ID),
    network,
    explorerBase:
      clean(process.env.NEXT_PUBLIC_EXPLORER_BASE) ?? `https://stellar.expert/explorer/${network}`,
    repoUrl: "https://github.com/standing-order-labs/standing-order",
  };
}

export function contractUrl(config: SiteConfig): string | null {
  return config.contractId ? `${config.explorerBase}/contract/${config.contractId}` : null;
}
