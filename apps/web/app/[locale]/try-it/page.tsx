import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMessages, isLocale, type Locale } from "../../../lib/i18n";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const messages = getMessages(locale);
  return {
    title: `${messages.tryIt.title} — Standing Order`,
    description: messages.tryIt.intro,
    alternates: {
      canonical: `/${locale}/try-it`,
    },
  };
}

export default async function TryItPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const typedLocale: Locale = locale;
  const messages = getMessages(typedLocale).tryIt;

  return (
    <main>
      <h1>{messages.title}</h1>
      <p>{messages.intro}</p>

      <section aria-labelledby="install-heading">
        <h2 id="install-heading">{messages.installHeading}</h2>
        <p>
          Install the Freighter wallet extension from the official site:{" "}
          <a href="https://www.freighter.app/" rel="noreferrer">
            freighter.app
          </a>
          . Freighter is also listed in the official Stellar wallet directory at{" "}
          <a href="https://stellar.org/wallets" rel="noreferrer">
            stellar.org/wallets
          </a>
          . Create a new wallet and store the recovery phrase somewhere safe — testnet or not, treat
          it like a real secret.
        </p>
      </section>

      <section aria-labelledby="network-heading">
        <h2 id="network-heading">{messages.networkHeading}</h2>
        <p>
          Open the Freighter extension, click the network name at the top (it usually reads
          &quot;Main Net&quot;), and choose <strong>Test Net</strong> from the list. Freighter
          documents this switch in its own help center:{" "}
          <a href="https://docs.freighter.app/docs/userguide/account_creation" rel="noreferrer">
            docs.freighter.app
          </a>
          .
        </p>
      </section>

      <section aria-labelledby="fund-heading">
        <h2 id="fund-heading">{messages.fundHeading}</h2>
        <p>
          Copy your public key from Freighter (it starts with <code>G</code>), then open the
          official Stellar laboratory Friendbot at{" "}
          <a href="https://laboratory.stellar.org/#account-creator?network=test" rel="noreferrer">
            laboratory.stellar.org
          </a>{" "}
          and paste the address to fund it with test XLM. You can also call Friendbot directly:
        </p>
        <pre>
          <code>curl &quot;https://friendbot.stellar.org/?addr=YOUR_PUBLIC_KEY&quot;</code>
        </pre>
      </section>

      <p>{messages.outro}</p>
    </main>
  );
}
