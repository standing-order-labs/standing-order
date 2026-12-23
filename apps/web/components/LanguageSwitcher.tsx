import type { Locale } from "../lib/i18n";

const otherLocale: Record<Locale, Locale> = { en: "es", es: "en" };

export function LanguageSwitcher({ locale, label }: { locale: Locale; label: string }) {
  const target = otherLocale[locale];
  return (
    <nav aria-label="Language">
      <a href={`/${target}`} hrefLang={target}>
        {label}
      </a>
    </nav>
  );
}
