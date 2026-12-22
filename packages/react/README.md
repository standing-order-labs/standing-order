# @standing-order/react

React hooks built on `@standing-order/sdk` for reading Standing Order
contract state, with loading, error and refetch handling so apps don't
rewrite that boilerplate per component.

This package contains no wallet connection or transaction signing code.

## Hooks

- `usePlan(client, planId)`
- `useSubscription(client, subscriptionId)`

Both return `{ data, loading, error, refetch }`.

## Example

```tsx
import { StandingOrderClient } from "@standing-order/sdk";
import { usePlan } from "@standing-order/react";

const client = new StandingOrderClient({
  rpcUrl: "https://soroban-testnet.stellar.org",
  contractId: "C...",
});

function PlanDetails({ planId }: { planId: string }) {
  const { data, loading, error, refetch } = usePlan(client, planId);

  if (loading) return <p>Loading plan…</p>;
  if (error) return <button onClick={refetch}>Retry: {error.message}</button>;
  if (!data) return null;

  return (
    <p>
      {data.amount} {data.asset} every {data.intervalSeconds}s to {data.recipient}
    </p>
  );
}
```

## Test

```sh
npm run build -w packages/sdk
node --test packages/react/src/__tests__
```

The tests exercise a mocked client (no live RPC) covering both the
success and error paths the hooks depend on.
