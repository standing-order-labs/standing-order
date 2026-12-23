/** Where a submitted transaction is in its life. */
export type TransactionState =
  /** Nothing has been submitted yet. */
  | { phase: "idle" }
  /** Waiting for a signature or for the network. `hash` is known once it is submitted. */
  | { phase: "pending"; hash?: string }
  /** The transaction succeeded on chain. */
  | { phase: "success"; hash: string }
  /** It was rejected or failed. `hash` is set only if it reached the network. */
  | { phase: "error"; message: string; hash?: string };

export interface TransactionStatusProps {
  /** Current state of the transaction. */
  state: TransactionState;
  /** Explorer base URL, e.g. `getSiteConfig().explorerBase`. */
  explorerBase: string;
  /** What the transaction does, used in the messages, e.g. "Subscription". Default: "Transaction". */
  label?: string;
}

/** Explorer page for a transaction hash. */
export function transactionUrl(explorerBase: string, hash: string): string {
  return `${explorerBase.replace(/\/+$/, "")}/tx/${encodeURIComponent(hash)}`;
}

function statusText(state: TransactionState, label: string): string | null {
  switch (state.phase) {
    case "idle":
      return null;
    case "pending":
      return `${label} pending…`;
    case "success":
      return `${label} confirmed.`;
    case "error":
      return `${label} failed: ${state.message}`;
  }
}

/**
 * Shows the progress of one transaction. Keep it mounted from the start and
 * change `state`: the live region is rendered even when idle, because screen
 * readers only announce changes to a region that is already on the page.
 */
export function TransactionStatus({ state, explorerBase, label = "Transaction" }: TransactionStatusProps) {
  const text = statusText(state, label);
  const hash = state.phase === "idle" ? undefined : state.hash;
  return (
    <div role="status" aria-live="polite" aria-busy={state.phase === "pending"} data-phase={state.phase}>
      {text ? <p className={state.phase === "error" ? "wallet-error" : undefined}>{text}</p> : null}
      {hash ? (
        <a href={transactionUrl(explorerBase, hash)} rel="noreferrer">
          View the transaction on the explorer
        </a>
      ) : null}
    </div>
  );
}
