import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../globals.css";

const SITE_DESCRIPTION =
  "Non-custodial recurring payments on Stellar. A testnet demo of the Standing Order Soroban contract.";

const metadataBase = (() => {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return undefined;
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
})();

export const metadata: Metadata = {
  metadataBase,
  title: {
    default: "Standing Order",
    template: "%s | Standing Order",
  },
  description: SITE_DESCRIPTION,
  openGraph: {
    title: "Standing Order",
    description: SITE_DESCRIPTION,
    type: "website",
    siteName: "Standing Order",
  },
  twitter: {
    card: "summary_large_image",
    title: "Standing Order",
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
