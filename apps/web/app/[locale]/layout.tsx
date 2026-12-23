import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import "../globals.css";
import { getSiteUrl } from "../../lib/site";
import { isLocale, locales, type Locale } from "../../lib/i18n";

const siteUrl = getSiteUrl();

// Anything but a known locale is a 404, rendered by global-not-found.tsx.
export const dynamicParams = false;

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return {
    metadataBase: new URL(siteUrl),
    title: "Standing Order",
    description:
      locale === "es"
        ? "Pagos recurrentes no custodiales en Stellar. Una demo en testnet del contrato Soroban de Standing Order."
        : "Non-custodial recurring payments on Stellar. A testnet demo of the Standing Order Soroban contract.",
    alternates: {
      canonical: `/${locale}`,
      languages: {
        en: "/en",
        es: "/es",
      },
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const typedLocale: Locale = locale;

  return (
    <html lang={typedLocale}>
      <body>{children}</body>
    </html>
  );
}
