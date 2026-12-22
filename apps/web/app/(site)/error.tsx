"use client";

import Link from "next/link";
import { SiteFooter } from "../../components/SiteFooter";
import { StatusBanner } from "../../components/StatusBanner";
import { getSiteConfig } from "../../lib/config";
import { defaultLocale, getMessages } from "../../lib/i18n";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const config = getSiteConfig();
  const messages = getMessages(defaultLocale);

  return (
    <>
      <StatusBanner text={messages.banner.text} />
      <main>
        <h1>Something went wrong</h1>
        <p>An unexpected error interrupted this page. No on-chain actions were submitted.</p>
        <section className="card" aria-labelledby="error-recovery-heading">
          <h2 id="error-recovery-heading">What you can do</h2>
          <p className="muted">Try rendering this view again, or return to the Standing Order home page.</p>
          <div style={{ display: "flex", gap: "1rem", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" onClick={() => reset()}>
              Try again
            </button>
            <Link href="/">Back to home</Link>
          </div>
        </section>
      </main>
      <SiteFooter config={config} messages={messages.footer} />
    </>
  );
}
