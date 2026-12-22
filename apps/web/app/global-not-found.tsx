import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "../components/SiteFooter";
import { StatusBanner } from "../components/StatusBanner";
import { getSiteConfig } from "../lib/config";
import { defaultLocale, getMessages } from "../lib/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: "Page not found · Standing Order",
  description: "The requested Standing Order page could not be found.",
};

// The app has two root layouts, `(site)` and `[locale]`, so this page brings
// its own <html> and <body>.
export default function NotFoundPage() {
  const config = getSiteConfig();
  const messages = getMessages(defaultLocale);

  return (
    <html lang={defaultLocale}>
      <body>
        <StatusBanner text={messages.banner.text} />
        <main>
          <h1>Page not found</h1>
          <p>The page you requested does not exist or may have moved.</p>
          <section className="card" aria-labelledby="not-found-links-heading">
            <h2 id="not-found-links-heading">Where to go next</h2>
            <ul>
              <li>
                <Link href="/">Standing Order home</Link> — view contract status and available plans
              </li>
              <li>
                <Link href="/subscription">Look up a subscription</Link> — inspect status and next charge time
              </li>
              <li>
                <Link href="/docs">Documentation</Link> — protocol, developer, and security guides
              </li>
            </ul>
          </section>
        </main>
        <SiteFooter config={config} messages={messages.footer} />
      </body>
    </html>
  );
}
