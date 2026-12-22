import type { Metadata } from "next";
import { SiteFooter } from "../../../components/SiteFooter";
import { StatusBanner } from "../../../components/StatusBanner";
import { SubscriptionLookup } from "../../../components/SubscriptionLookup";
import { getSiteConfig } from "../../../lib/config";
import { defaultLocale, getMessages } from "../../../lib/i18n";

export const metadata: Metadata = {
  title: "Look up a subscription · Standing Order",
  description: "See a Standing Order subscription's plan, status and next charge time. Read-only.",
};

export default async function SubscriptionPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  const config = getSiteConfig();
  const messages = getMessages(defaultLocale);
  const { id } = await searchParams;
  const initialId = typeof id === "string" ? id : undefined;
  return (
    <>
      <StatusBanner text={messages.banner.text} />
      <main>
        <p>
          <a href="/">← Standing Order</a>
        </p>
        <h1>Look up a subscription</h1>
        <p>
          Enter a subscription id to see its plan, status and when it can next be charged. You can link to a
          lookup directly with <code>/subscription?id=1</code>.
        </p>
        <SubscriptionLookup
          contractId={config.contractId}
          explorerBase={config.explorerBase}
          initialId={initialId}
        />
      </main>
      <SiteFooter config={config} messages={messages.footer} />
    </>
  );
}
