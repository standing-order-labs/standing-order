export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
  refetch: () => void;
}

/** The subset of @standing-order/sdk's StandingOrderClient these hooks need. */
export interface MinimalStandingOrderClient {
  getPlan(planId: string): Promise<unknown>;
  getSubscription(subscriptionId: string): Promise<unknown>;
}
