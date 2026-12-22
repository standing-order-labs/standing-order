import { contractUrl, type SiteConfig } from "../lib/config";
import { getContractChainInfo } from "../lib/contract";
import { CopyIdButton } from "./CopyIdButton";

export async function ContractCard({ config }: { config: SiteConfig }) {
  const url = contractUrl(config);
  const chainInfo = config.contractId ? await getContractChainInfo(config) : null;
  return (
    <section aria-labelledby="contract-heading" className="card">
      <h2 id="contract-heading">Live contract</h2>
      <dl>
        <dt>Network</dt>
        <dd>{config.network}</dd>
        <dt>Contract ID</dt>
        <dd>
          {config.contractId ? (
            <span className="contract-id">
              <code>{config.contractId}</code>
              <CopyIdButton value={config.contractId} />
            </span>
          ) : (
            <em>Not configured. Set NEXT_PUBLIC_CONTRACT_ID.</em>
          )}
        </dd>
        <dt>Contract version</dt>
        <dd>
          {chainInfo?.version != null ? chainInfo.version : <em>{chainInfo?.error ?? "Unavailable"}</em>}
        </dd>
        <dt>Admin</dt>
        <dd>
          {chainInfo?.admin ? <code>{chainInfo.admin}</code> : <em>{chainInfo?.error ?? "Unavailable"}</em>}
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
