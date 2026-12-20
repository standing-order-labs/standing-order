import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Try it on testnet — Standing Order",
  description: "Set up Freighter on Stellar testnet to try the Standing Order demo.",
  alternates: {
    canonical: "/try-it",
  },
};

export default function TryItPage() {
  return (
    <main>
      <h1>Try it on testnet</h1>
      <p>
        This page only explains how to get a testnet wallet ready. It does not ask for any wallet
        connection or permission.
      </p>

      <section aria-labelledby="install-heading">
        <h2 id="install-heading">1. Install Freighter</h2>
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
        <h2 id="network-heading">2. Switch to Test Net</h2>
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
        <h2 id="fund-heading">3. Fund the account with Friendbot</h2>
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

      <p>
        Once Freighter is on Test Net and funded, you are ready to use the demo contract — no
        connection is requested from this page.
      </p>
    </main>
  );
}
