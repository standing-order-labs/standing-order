import type { SiteConfig } from "../lib/config";

export function SiteFooter({ config }: { config: SiteConfig }) {
  return (
    <footer>
      <a href={config.repoUrl}>Source</a> · <a href="/docs">Docs</a> ·{" "}
      <a href={`${config.repoUrl}/blob/main/docs/ARCHITECTURE.md`}>Architecture</a> ·{" "}
      <a href={`${config.repoUrl}/blob/main/docs/THREAT_MODEL.md`}>Threat model</a> ·{" "}
      <a href={`${config.repoUrl}/blob/main/SECURITY.md`}>Security policy</a>
    </footer>
  );
}
