import { contractUrl, type SiteConfig } from "../lib/config";

export function ContractCard({ config }: { config: SiteConfig }) {
  const url = contractUrl(config);
  return (
    <section aria-labelledby="contract-heading" className="card">
      <h2 id="contract-heading">Live contract</h2>
      <dl>
        <dt>Network</dt>
        <dd>{config.network}</dd>
        <dt>Contract ID</dt>
        <dd>
          {config.contractId ? (
            <code>{config.contractId}</code>
          ) : (
            <em>Not configured. Set NEXT_PUBLIC_CONTRACT_ID.</em>
          )}
        </dd>
      </dl>
      {url ? (
        <a href={url} rel="noreferrer">
          View on the explorer
        </a>
      ) : null}
    </section>
  );
}
