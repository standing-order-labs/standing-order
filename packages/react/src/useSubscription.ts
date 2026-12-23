import { useCallback, useEffect, useState } from "react";
import type { AsyncState, MinimalStandingOrderClient } from "./types.js";
import type { SubscriptionSummary } from "@standing-order/sdk";

export function useSubscription(
  client: MinimalStandingOrderClient,
  subscriptionId: string | null,
): AsyncState<SubscriptionSummary> {
  const [data, setData] = useState<SubscriptionSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [version, setVersion] = useState(0);

  const refetch = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!subscriptionId) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    client
      .getSubscription(subscriptionId)
      .then((result) => {
        if (!cancelled) setData(result as SubscriptionSummary);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err : new Error(String(err)));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, subscriptionId, version]);

  return { data, loading, error, refetch };
}
