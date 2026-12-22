"use client";

import { useState } from "react";
import type { SiteConfig } from "../lib/config";
import { PlanList } from "./PlanList";
import { WalletConnect } from "./WalletConnect";

export function WalletAndPlans({ config }: { config: SiteConfig }) {
  const [address, setAddress] = useState<string | null>(null);
  return (
    <>
      <WalletConnect onAddressChange={setAddress} />
      <PlanList config={config} sourceAddress={address} />
    </>
  );
}
