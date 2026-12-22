"use client";

import { useEffect, useState } from "react";
import { listRecentPlans, type PlanSummary } from "../lib/contract";
import type { SiteConfig } from "../lib/config";

export interface PlanListProps {
  config: SiteConfig;
  /** The connected wallet's address, if any. Used to shape the read simulation; does not sign anything. */
  sourceAddress: string | null;
}

type LoadState = "loading" | "loaded" | "error";

function formatPeriod(seconds: bigint): string {
  const days = seconds / 86_400n;
  if (days >= 1n) {
    return `${days.toString()} day${days === 1n ? "" : "s"}`;
  }
  const hours = seconds / 3_600n;
  return `${hours.toString()} hour${hours === 1n ? "" : "s"}`;
}

export function PlanList({ config, sourceAddress }: PlanListProps) {
  const [state, setState] = useState<LoadState>("loading");
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!config.contractId) {
      setState("error");
      setError("NEXT_PUBLIC_CONTRACT_ID is not configured.");
      return;
    }
    let cancelled = false;
    setState("loading");
    setError(null);
    listRecentPlans(config, sourceAddress ?? undefined)
      .then((result) => {
        if (cancelled) return;
        setPlans(result);
        setState("loaded");
      })
      .catch((err) => {
        if (cancelled) return;
        setState("error");
        setError(err instanceof Error ? err.message : "Could not load plans.");
      });
    return () => {
      cancelled = true;
    };
  }, [config, sourceAddress]);

  if (state === "loading") {
    return (
      <section aria-labelledby="plans-heading" className="card">
        <h2 id="plans-heading">Plans</h2>
        <p role="status">Loading plans...</p>
      </section>
    );
  }

  if (state === "error") {
    return (
      <section aria-labelledby="plans-heading" className="card">
        <h2 id="plans-heading">Plans</h2>
        <p role="alert" className="wallet-error">
          {error}
        </p>
      </section>
    );
  }

  if (plans.length === 0) {
    return (
      <section aria-labelledby="plans-heading" className="card">
        <h2 id="plans-heading">Plans</h2>
        <p>No plans have been created yet.</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="plans-heading" className="card">
      <h2 id="plans-heading">Plans</h2>
      <p className="muted">Most recent {plans.length} plan{plans.length === 1 ? "" : "s"}, newest first. Read-only.</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Plan</th>
            <th scope="col">Token</th>
            <th scope="col">Amount</th>
            <th scope="col">Period</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {plans.map((plan) => (
            <tr key={plan.planId.toString()}>
              <td>{plan.planId.toString()}</td>
              <td>
                <code title={plan.token}>{plan.token.slice(0, 4)}...{plan.token.slice(-4)}</code>
              </td>
              <td>{plan.amount.toString()}</td>
              <td>{formatPeriod(plan.period)}</td>
              <td>{plan.active ? "Active" : "Deactivated"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
