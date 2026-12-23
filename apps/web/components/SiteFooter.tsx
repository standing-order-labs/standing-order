import type { SiteConfig } from "../lib/config";
import type { Messages } from "../lib/i18n";

export function SiteFooter({
  config,
  messages,
}: {
  config: SiteConfig;
  messages: Messages["footer"];
}) {
  return (
    <footer>
      <a href={config.repoUrl}>{messages.source}</a> · <a href="/docs">{messages.docs}</a> ·{" "}
      <a href={`${config.repoUrl}/blob/main/docs/ARCHITECTURE.md`}>{messages.architecture}</a> ·{" "}
      <a href={`${config.repoUrl}/blob/main/docs/THREAT_MODEL.md`}>{messages.threatModel}</a> ·{" "}
      <a href={`${config.repoUrl}/blob/main/SECURITY.md`}>{messages.security}</a>
    </footer>
  );
}
