import { contractUrl, type SiteConfig } from "../lib/config";
import type { Messages } from "../lib/i18n";

export function ContractCard({
  config,
  messages,
}: {
  config: SiteConfig;
  messages: Messages["contractCard"];
}) {
  const url = contractUrl(config);
  return (
    <section aria-labelledby="contract-heading" className="card">
      <h2 id="contract-heading">{messages.heading}</h2>
      <dl>
        <dt>{messages.network}</dt>
        <dd>{config.network}</dd>
        <dt>{messages.contractId}</dt>
        <dd>
          {config.contractId ? <code>{config.contractId}</code> : <em>{messages.notConfigured}</em>}
        </dd>
      </dl>
      {url ? (
        <a href={url} rel="noreferrer">
          {messages.viewOnExplorer}
        </a>
      ) : null}
    </section>
  );
}
