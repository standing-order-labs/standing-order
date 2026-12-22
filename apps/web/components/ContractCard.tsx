import { contractUrl, type SiteConfig } from "../lib/config";
import { getContractChainInfo } from "../lib/contract";
import type { Messages } from "../lib/i18n";
import { CopyIdButton } from "./CopyIdButton";

export async function ContractCard({
  config,
  messages,
}: {
  config: SiteConfig;
  messages: Messages["contractCard"];
}) {
  const url = contractUrl(config);
  const chainInfo = config.contractId ? await getContractChainInfo(config) : null;
  return (
    <section aria-labelledby="contract-heading" className="card">
      <h2 id="contract-heading">{messages.heading}</h2>
      <dl>
        <dt>{messages.network}</dt>
        <dd>{config.network}</dd>
        <dt>{messages.contractId}</dt>
        <dd>
          {config.contractId ? (
            <span className="contract-id">
              <code>{config.contractId}</code>
              <CopyIdButton value={config.contractId} />
            </span>
          ) : (
            <em>{messages.notConfigured}</em>
          )}
        </dd>
        <dt>{messages.version}</dt>
        <dd>
          {chainInfo?.version != null ? chainInfo.version : <em>{chainInfo?.error ?? messages.unavailable}</em>}
        </dd>
        <dt>{messages.admin}</dt>
        <dd>
          {chainInfo?.admin ? <code>{chainInfo.admin}</code> : <em>{chainInfo?.error ?? messages.unavailable}</em>}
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
