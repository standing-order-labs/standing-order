"use client";

import { useState, type FormEvent } from "react";
import { isValidContractAddress } from "../lib/stellarAddress";
import type { Messages } from "../lib/i18n";

type Status = "idle" | "loading" | "allowed" | "not-allowed" | "invalid-address" | "error";

export function TokenAllowlistCheck({ messages }: { messages: Messages["allowlist"] }) {
  const [tokenId, setTokenId] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (!isValidContractAddress(tokenId)) {
      setStatus("invalid-address");
      return;
    }

    setStatus("loading");
    try {
      const res = await fetch("/api/check-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenId }),
      });
      const data = await res.json();
      if (data.status === "allowed" || data.status === "not-allowed" || data.status === "invalid-address") {
        setStatus(data.status);
      } else {
        setStatus("error");
        setMessage(data.message ?? null);
      }
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Network error");
    }
  }

  return (
    <section aria-labelledby="allowlist-heading" className="card">
      <h2 id="allowlist-heading">{messages.heading}</h2>
      <p>{messages.description}</p>
      <form onSubmit={handleSubmit}>
        <label htmlFor="token-id">{messages.label}</label>
        <input
          id="token-id"
          name="token-id"
          type="text"
          value={tokenId}
          onChange={(event) => setTokenId(event.target.value)}
          placeholder="C..."
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" disabled={status === "loading"}>
          {messages.submit}
        </button>
      </form>
      {status === "invalid-address" && <p role="alert">{messages.invalid}</p>}
      {status === "allowed" && <p role="status">{messages.allowed}</p>}
      {status === "not-allowed" && <p role="status">{messages.notAllowed}</p>}
      {status === "error" && (
        <p role="alert">
          {messages.error}
          {message ? `: ${message}` : "."}
        </p>
      )}
    </section>
  );
}
