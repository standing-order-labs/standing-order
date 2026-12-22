import { notFound } from "next/navigation";
import { ContractCard } from "../../components/ContractCard";
import { HowItWorks } from "../../components/HowItWorks";
import { SiteFooter } from "../../components/SiteFooter";
import { StatusBanner } from "../../components/StatusBanner";
import { TokenAllowlistCheck } from "../../components/TokenAllowlistCheck";
import { WalletAndPlans } from "../../components/WalletAndPlans";
import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { getSiteConfig } from "../../lib/config";
import { getMessages, isLocale, type Locale } from "../../lib/i18n";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const typedLocale: Locale = locale;
  const messages = getMessages(typedLocale);
  const config = getSiteConfig();

  return (
    <>
      <StatusBanner text={messages.banner.text} />
      <main>
        <LanguageSwitcher locale={typedLocale} label={messages.language.switchTo} />
        <h1>{messages.home.title}</h1>
        <p>{messages.home.intro}</p>
        <ContractCard config={config} messages={messages.contractCard} />
        <WalletAndPlans config={config} />
        <HowItWorks messages={messages.howItWorks} />
        <TokenAllowlistCheck messages={messages.allowlist} />
        <p>
          <a href={`/${typedLocale}/try-it`}>{messages.home.tryItLink}</a>
        </p>
        <p>
          <a href="/try-it">{messages.home.tryItCliLink}</a>
        </p>
      </main>
      <SiteFooter config={config} messages={messages.footer} />
    </>
  );
}
