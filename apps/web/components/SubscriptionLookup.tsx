"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  LookupError,
  formatAmount,
  formatPeriod,
  lookupNetwork,
  lookupSubscription,
  parseSubscriptionId,
  type SubscriptionView,
} from "../lib/subscriptionLookup";

type State =
  | { phase: "idle" }
  | { phase: "loading"; id: string }
  | { phase: "done"; sub: SubscriptionView }
  | { phase: "error"; message: string };

const STATUS_TEXT: Record<SubscriptionView["status"], string> = {
  Active: "Active",
  Due: "Active, payment due",
  Cancelled: "Cancelled",
};

export function SubscriptionLookup({
  contractId,
  explorerBase,
  initialId,
}: {
  contractId: string | null;
  explorerBase: string;
  initialId?: string;
}) {
  const inputId = useId();
  const hintId = useId();
  const [value, setValue] = useState(initialId ?? "");
  const [state, setState] = useState<State>({ phase: "idle" });
  const resultRef = useRef<HTMLDivElement>(null);

  const run = useCallback(
    async (raw: string) => {
      let id: bigint;
      try {
        id = parseSubscriptionId(raw);
      } catch (err) {
        setState({ phase: "error", message: (err as Error).message });
        return;
      }
      if (!contractId) {
        setState({ phase: "error", message: "This site has no contract configured (NEXT_PUBLIC_CONTRACT_ID)." });
        return;
      }
      setState({ phase: "loading", id: id.toString() });
      try {
        const sub = await lookupSubscription(lookupNetwork(contractId), id);
        setState({ phase: "done", sub });
      } catch (err) {
        const message =
          err instanceof LookupError ? err.message : "Something went wrong while reading the contract.";
        setState({ phase: "error", message });
      }
    },
    [contractId],
  );

  useEffect(() => {
    if (initialId) void run(initialId);
  }, [initialId, run]);

  useEffect(() => {
    if (state.phase === "done" || state.phase === "error") resultRef.current?.focus();
  }, [state.phase]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(value);
  }

  return (
    <section aria-labelledby="lookup-heading" className="card">
      <h2 id="lookup-heading">Search by id</h2>
      <form onSubmit={onSubmit} noValidate>
        <label htmlFor={inputId}>Subscription id</label>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", margin: "0.25rem 0" }}>
          <input
            id={inputId}
            name="id"
            inputMode="numeric"
            autoComplete="off"
            aria-describedby={hintId}
            aria-invalid={state.phase === "error" ? true : undefined}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            style={{ flex: "1 1 8rem", font: "inherit", padding: "0.4rem 0.6rem" }}
          />
          <button type="submit" disabled={state.phase === "loading"} style={{ font: "inherit", padding: "0.4rem 1rem" }}>
            {state.phase === "loading" ? "Looking up…" : "Look up"}
          </button>
        </div>
        <p id={hintId} style={{ color: "var(--muted)", fontSize: "0.85rem", margin: 0 }}>
          Read-only: this asks the contract through a simulated call. Nothing is signed or sent.
        </p>
      </form>

      <div ref={resultRef} tabIndex={-1} aria-live="polite" style={{ outline: "none", marginTop: "1rem" }}>
        {state.phase === "loading" ? <p>Reading subscription {state.id}…</p> : null}
        {state.phase === "error" ? (
          <p role="alert" style={{ background: "var(--warn-bg)", color: "var(--warn-fg)", padding: "0.5rem 0.75rem" }}>
            {state.message}
          </p>
        ) : null}
        {state.phase === "done" ? <SubscriptionDetails sub={state.sub} explorerBase={explorerBase} /> : null}
      </div>
    </section>
  );
}

function SubscriptionDetails({ sub, explorerBase }: { sub: SubscriptionView; explorerBase: string }) {
  const next = new Date(Number(sub.nextCharge) * 1000);
  return (
    <>
      <h3 style={{ marginBottom: "0.5rem" }}>Subscription {sub.id.toString()}</h3>
      <dl>
        <dt>Status</dt>
        <dd>{STATUS_TEXT[sub.status]}</dd>
        <dt>Due now</dt>
        <dd>{sub.due ? "Yes, any keeper can charge it now" : "No"}</dd>
        <dt>Next charge</dt>
        <dd>
          {sub.status === "Cancelled" ? (
            "None, the subscription is cancelled"
          ) : (
            <time dateTime={next.toISOString()}>{next.toUTCString()}</time>
          )}
        </dd>
        <dt>Plan</dt>
        <dd>
          #{sub.planId.toString()}
          {sub.planActive ? "" : " (deactivated by the merchant)"}
        </dd>
        <dt>Amount per period</dt>
        <dd>
          {formatAmount(sub.amount)} of token <code>{sub.token}</code>
        </dd>
        <dt>Period</dt>
        <dd>{formatPeriod(sub.periodSecs)}</dd>
        <dt>Payments so far</dt>
        <dd>{sub.charges}</dd>
        <dt>Subscriber</dt>
        <dd>
          <a href={`${explorerBase}/account/${sub.subscriber}`} rel="noreferrer">
            <code>{sub.subscriber}</code>
          </a>
        </dd>
      </dl>
    </>
  );
}
