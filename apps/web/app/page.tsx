import { ContractCard } from "../components/ContractCard";
import { HowItWorks } from "../components/HowItWorks";
import { SiteFooter } from "../components/SiteFooter";
import { StatusBanner } from "../components/StatusBanner";
import { TokenAllowlistCheck } from "../components/TokenAllowlistCheck";
import { getSiteConfig } from "../lib/config";

export default function HomePage() {
  const config = getSiteConfig();
  return (
    <>
      <StatusBanner />
      <main>
        <h1>Standing Order</h1>
        <p>
          Pull-based recurring payments for Stellar. Merchants publish plans, subscribers opt in once, and anyone can
          trigger each due payment. Funds move straight from subscriber to merchant, and the contract never holds a
          balance.
        </p>
        <ContractCard config={config} />
        <HowItWorks />
        <TokenAllowlistCheck />
        <p>
          <a href="/try-it">Set up a testnet wallet to try it →</a>
        </p>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
