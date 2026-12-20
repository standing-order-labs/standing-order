import { useCallback, useEffect, useState } from "react";
import type { AsyncState, MinimalStandingOrderClient } from "./types";
import type { Plan } from "@standing-order/sdk";

export function usePlan(client: MinimalStandingOrderClient, planId: string | null): AsyncState<Plan> {
  const [data, setData] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [version, setVersion] = useState(0);

  const refetch = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!planId) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    client
      .getPlan(planId)
      .then((result) => {
        if (!cancelled) setData(result as Plan);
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
  }, [client, planId, version]);

  return { data, loading, error, refetch };
}
